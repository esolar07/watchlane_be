import { prisma } from "../lib/prisma";
import { recomputeThreadCoverage } from "./thread-coverage.service";
import { DEFAULT_SLA_MINUTES } from "../config/sla";
import { computeDeadline, CycleMessage, DerivedCycle, deriveCycles, evaluateCycleOutcome, findFirstReplyAfter } from "../lib/sla-cycles";
import type { SlaRecord } from "../generated/prisma/client";

type ThreadForSla = NonNullable<Awaited<ReturnType<typeof loadThreadForSla>>>;

export async function syncSlaRecordsForThread(threadId: string, now: Date = new Date()): Promise<void> {
  const thread = await loadThreadForSla(threadId);
  if (!thread) return;
  const records = await resolveOpenRecords(thread.slaRecords, thread.messages, now);
  const newCycles = findCyclesAfterRecordedHistory(thread, records);
  await createRecordsForCycles(thread, newCycles, now);
}

export async function syncSlaRecordsSafely(threadId: string): Promise<void> {
  try { await syncSlaRecordsForThread(threadId); } catch (error) {
    console.error(`[sla] Failed to record SLA cycles for thread ${threadId}:`, error);
  }
}

export async function refreshThreadCoverageAndSla(threadId: string): Promise<void> {
  await recomputeThreadCoverage(threadId);
  await syncSlaRecordsSafely(threadId);
}

function loadThreadForSla(threadId: string) {
  return prisma.thread.findUnique({
    where: { id: threadId },
    select: {
      id: true, teamId: true, emailAccountId: true, dismissedAt: true,
      team: { select: { settings: { select: { slaMinutes: true } } } },
      messages: { where: { isTracked: true }, select: { id: true, direction: true, sentAt: true }, orderBy: [{ sentAt: "asc" }, { id: "asc" }] },
      slaRecords: { orderBy: { receivedAt: "asc" } },
    },
  });
}

async function resolveOpenRecords(records: SlaRecord[], messages: CycleMessage[], now: Date): Promise<SlaRecord[]> {
  return Promise.all(records.map((record) => resolveRecordIfAnswered(record, messages, now)));
}

function isAwaitingReply(record: SlaRecord): boolean {
  return record.firstResponseAt === null && record.resolvedAt === null && record.status !== "EXCLUDED";
}

async function resolveRecordIfAnswered(record: SlaRecord, messages: CycleMessage[], now: Date): Promise<SlaRecord> {
  if (!isAwaitingReply(record)) return record;
  const firstResponseAt = findFirstReplyAfter(record.receivedAt, messages);
  if (!firstResponseAt) return record;
  const outcome = evaluateCycleOutcome(record.deadlineAt, firstResponseAt, now);
  return prisma.slaRecord.update({ where: { id: record.id }, data: { firstResponseAt, ...outcome } });
}

function findCyclesAfterRecordedHistory(thread: ThreadForSla, records: SlaRecord[]): DerivedCycle[] {
  if (thread.dismissedAt) return [];
  const latest = records[records.length - 1];
  if (latest && !latest.firstResponseAt) return [];
  const unrecordedMessages = latest ? thread.messages.filter((message) => message.sentAt > latest.firstResponseAt!) : thread.messages;
  return deriveCycles(unrecordedMessages);
}

async function createRecordsForCycles(thread: ThreadForSla, cycles: DerivedCycle[], now: Date): Promise<void> {
  if (cycles.length === 0) return;
  const slaMinutes = thread.team.settings?.slaMinutes ?? DEFAULT_SLA_MINUTES;
  const rows = cycles.map((cycle) => buildRecordRow(thread, cycle, slaMinutes, now));
  await prisma.slaRecord.createMany({ data: rows, skipDuplicates: true });
}

function buildRecordRow(thread: ThreadForSla, cycle: DerivedCycle, slaMinutes: number, now: Date) {
  const deadlineAt = computeDeadline(cycle.receivedAt, slaMinutes);
  const outcome = evaluateCycleOutcome(deadlineAt, cycle.firstResponseAt, now);
  const location = { teamId: thread.teamId, threadId: thread.id, emailAccountId: thread.emailAccountId };
  return { ...location, ...cycle, ...outcome, slaMinutes, deadlineAt, reconstructed: now > deadlineAt };
}
