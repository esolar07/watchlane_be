import { prisma } from "../src/lib/prisma";
import type { MessageDirection } from "../src/generated/prisma/client";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export interface MessageSpec {
  direction: MessageDirection;
  sentAt: Date;
  isTracked?: boolean;
}

let threadSequence = 0;

export function setTeamSlaMinutes(teamId: string, slaMinutes: number) {
  return prisma.teamSettings.upsert({ where: { teamId }, create: { teamId, slaMinutes }, update: { slaMinutes } });
}

export async function createThreadWithMessages(teamId: string, emailAccountId: string, messages: MessageSpec[]) {
  threadSequence += 1;
  const lastMessageAt = messages.length ? messages[messages.length - 1].sentAt : new Date();
  const thread = await prisma.thread.create({ data: { teamId, emailAccountId, externalThreadId: `conversation-${threadSequence}`, lastMessageAt } });
  await addMessages(thread.id, teamId, messages);
  return thread;
}

export async function addMessages(threadId: string, teamId: string, messages: MessageSpec[]) {
  for (const message of messages) {
    threadSequence += 1;
    await prisma.message.create({ data: { teamId, threadId, externalId: `message-${threadSequence}`, direction: message.direction, sender: "someone@example.test", recipients: [], body: "", sentAt: message.sentAt, isTracked: message.isTracked ?? true } });
  }
}

export function inbound(sentAt: Date, isTracked = true): MessageSpec {
  return { direction: "INBOUND", sentAt, isTracked };
}

export function outbound(sentAt: Date, isTracked = true): MessageSpec {
  return { direction: "OUTBOUND", sentAt, isTracked };
}

export function minutesAfter(base: Date, minutes: number): Date {
  return new Date(base.getTime() + minutes * MINUTE_MS);
}

export function recordsForThread(threadId: string) {
  return prisma.slaRecord.findMany({ where: { threadId }, orderBy: { receivedAt: "asc" } });
}
