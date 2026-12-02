import type { MessageDirection, SlaRecordStatus } from "../generated/prisma/client";

export interface CycleMessage {
  id: string;
  direction: MessageDirection;
  sentAt: Date;
}

export interface DerivedCycle {
  openingMessageId: string;
  receivedAt: Date;
  firstResponseAt: Date | null;
}

export interface CycleOutcome {
  status: SlaRecordStatus;
  breachedAt: Date | null;
  breachDurationSeconds: number | null;
  resolvedAt: Date | null;
}

const PENDING_OUTCOME: CycleOutcome = { status: "PENDING", breachedAt: null, breachDurationSeconds: null, resolvedAt: null };

export function deriveCycles(messagesInSentOrder: CycleMessage[]): DerivedCycle[] {
  const cycles: DerivedCycle[] = [];
  for (const message of messagesInSentOrder) applyMessageToCycles(cycles, message);
  return cycles;
}

function applyMessageToCycles(cycles: DerivedCycle[], message: CycleMessage): void {
  const openCycle = cycles.find((cycle) => cycle.firstResponseAt === null);
  if (message.direction === "INBOUND" && !openCycle) cycles.push({ openingMessageId: message.id, receivedAt: message.sentAt, firstResponseAt: null });
  if (message.direction === "OUTBOUND" && openCycle) openCycle.firstResponseAt = findReplyTime(openCycle, message);
}

function findReplyTime(openCycle: DerivedCycle, outbound: CycleMessage): Date | null {
  return outbound.sentAt > openCycle.receivedAt ? outbound.sentAt : null;
}

export function findFirstReplyAfter(receivedAt: Date, messagesInSentOrder: CycleMessage[]): Date | null {
  const reply = messagesInSentOrder.find((message) => message.direction === "OUTBOUND" && message.sentAt > receivedAt);
  return reply?.sentAt ?? null;
}

export function computeDeadline(receivedAt: Date, slaMinutes: number): Date {
  return new Date(receivedAt.getTime() + slaMinutes * 60_000);
}

export function secondsBetween(earlier: Date, later: Date): number {
  return Math.round((later.getTime() - earlier.getTime()) / 1000);
}

export function evaluateCycleOutcome(deadlineAt: Date, firstResponseAt: Date | null, now: Date): CycleOutcome {
  if (firstResponseAt && firstResponseAt <= deadlineAt) return { status: "MET", breachedAt: null, breachDurationSeconds: null, resolvedAt: firstResponseAt };
  if (firstResponseAt) return { status: "BREACHED", breachedAt: deadlineAt, breachDurationSeconds: secondsBetween(deadlineAt, firstResponseAt), resolvedAt: firstResponseAt };
  if (now > deadlineAt) return { status: "BREACHED", breachedAt: deadlineAt, breachDurationSeconds: null, resolvedAt: null };
  return PENDING_OUTCOME;
}
