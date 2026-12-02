import { prisma } from "../lib/prisma";
import { classifyUrgency, OpenThreadForBucketing } from "./dashboard-aggregate.service";
import type { LiveMailboxStatus } from "../types/reporting";

type OpenMailboxThread = OpenThreadForBucketing & { emailAccountId: string };

export async function loadLiveMailboxStatuses(mailboxIds: string[], now: Date = new Date()): Promise<Map<string, LiveMailboxStatus>> {
  const statuses = new Map(mailboxIds.map((id) => [id, emptyLiveStatus()]));
  const openThreads = await loadOpenThreads(mailboxIds);
  for (const thread of openThreads) countOpenThread(statuses.get(thread.emailAccountId)!, thread, now);
  return statuses;
}

function loadOpenThreads(mailboxIds: string[]): Promise<OpenMailboxThread[]> {
  return prisma.thread.findMany({
    where: { emailAccountId: { in: mailboxIds }, coverageStatus: "UNCOVERED", lastInboundAt: { not: null }, dismissedAt: null },
    select: { emailAccountId: true, teamId: true, lastInboundAt: true, team: { select: { name: true, settings: { select: { slaMinutes: true } } } } },
  });
}

function countOpenThread(status: LiveMailboxStatus, thread: OpenMailboxThread, now: Date): void {
  const urgency = classifyUrgency(thread, now.getTime());
  status.openConversations++;
  if (urgency === "at_risk") status.atRiskConversations++;
  if (urgency === "overdue") status.overdueConversations++;
}

function emptyLiveStatus(): LiveMailboxStatus {
  return { openConversations: 0, atRiskConversations: 0, overdueConversations: 0 };
}
