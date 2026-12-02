import { prisma } from "../lib/prisma";
import { config } from "../config/env";
import { getReportsSender, sendEmail } from "./email.service";
import { buildWeeklyReportEmail } from "../lib/email-templates/weekly-report";
import { emailErrorCode, isRetryableEmailError } from "../lib/email-delivery-error";
import type { WorkspaceReport } from "./workspace-report.service";
import type { EmailMessage } from "../types/email-provider";
import type { Prisma, WeeklyReportStatus } from "../generated/prisma/client";

export const MAX_DELIVERY_ATTEMPTS = 5;
const FIRST_RETRY_DELAY_MS = 5 * 60_000;
const MAX_RETRY_DELAY_MS = 2 * 60 * 60_000;
const SEND_LEASE_MS = 10 * 60_000;
const DELIVERY_BATCH_SIZE = 100;

type DeliveryWithReport = Prisma.ReportDeliveryGetPayload<{ include: { weeklyReport: { select: { id: true; metrics: true } } } }>;

export async function processDueDeliveries(now: Date = new Date()): Promise<number> {
  const due = await prisma.reportDelivery.findMany({ where: { deliveryStatus: "PENDING", nextAttemptAt: { lte: now } }, select: { id: true, weeklyReportId: true }, orderBy: { nextAttemptAt: "asc" }, take: DELIVERY_BATCH_SIZE });
  for (const delivery of due) await attemptDelivery(delivery.id, now);
  for (const reportId of new Set(due.map((delivery) => delivery.weeklyReportId))) await refreshReportStatus(reportId);
  return due.length;
}

async function attemptDelivery(deliveryId: string, now: Date): Promise<void> {
  if (!(await claimDelivery(deliveryId, now))) return;
  const delivery = await prisma.reportDelivery.findUniqueOrThrow({ where: { id: deliveryId }, include: { weeklyReport: { select: { id: true, metrics: true } } } });
  try {
    const result = await sendEmail(buildDeliveryEmail(delivery));
    await prisma.reportDelivery.update({ where: { id: deliveryId }, data: { deliveryStatus: "SENT", providerMessageId: result.id, sentAt: now, errorCode: null } });
  } catch (error) { await recordDeliveryFailure(delivery, error, now); }
}

async function claimDelivery(deliveryId: string, now: Date): Promise<boolean> {
  const leaseExpiresAt = new Date(now.getTime() + SEND_LEASE_MS);
  const claimed = await prisma.reportDelivery.updateMany({ where: { id: deliveryId, deliveryStatus: "PENDING", nextAttemptAt: { lte: now } }, data: { nextAttemptAt: leaseExpiresAt, attemptCount: { increment: 1 } } });
  return claimed.count === 1;
}

function buildDeliveryEmail(delivery: DeliveryWithReport): EmailMessage {
  const links = { reportUrl: `${config.frontendUrl}/reports/weekly/${delivery.weeklyReport.id}`, settingsUrl: `${config.frontendUrl}/reports/settings` };
  const content = buildWeeklyReportEmail(delivery.weeklyReport.metrics as unknown as WorkspaceReport, links);
  return { from: getReportsSender(), to: [{ address: delivery.recipientEmail }], ...content, idempotencyKey: `weekly-report-delivery:${delivery.id}` };
}

async function recordDeliveryFailure(delivery: DeliveryWithReport, error: unknown, now: Date): Promise<void> {
  const errorCode = emailErrorCode(error);
  const willRetry = isRetryableEmailError(error) && delivery.attemptCount < MAX_DELIVERY_ATTEMPTS;
  console.error(`[weekly-reports] Delivery ${delivery.id} attempt ${delivery.attemptCount} failed (${errorCode}); ${willRetry ? "will retry" : "giving up"}`);
  const nextState = willRetry ? { deliveryStatus: "PENDING" as const, nextAttemptAt: new Date(now.getTime() + retryDelayMs(delivery.attemptCount)) } : { deliveryStatus: "FAILED" as const };
  await prisma.reportDelivery.update({ where: { id: delivery.id }, data: { ...nextState, errorCode } });
}

export function retryDelayMs(attemptCount: number): number {
  return Math.min(FIRST_RETRY_DELAY_MS * 2 ** (attemptCount - 1), MAX_RETRY_DELAY_MS);
}

export async function refreshReportStatus(weeklyReportId: string): Promise<void> {
  const grouped = await prisma.reportDelivery.groupBy({ by: ["deliveryStatus"], where: { weeklyReportId }, _count: { _all: true } });
  const statuses = new Set(grouped.map((group) => group.deliveryStatus));
  const status: WeeklyReportStatus = statuses.has("PENDING") ? "GENERATED" : statuses.has("FAILED") ? "DELIVERY_FAILED" : "DELIVERED";
  await prisma.weeklyReport.update({ where: { id: weeklyReportId }, data: { status } });
}

export async function requeueFailedDeliveries(weeklyReportId: string, now: Date = new Date()): Promise<number> {
  const requeued = await prisma.reportDelivery.updateMany({ where: { weeklyReportId, deliveryStatus: "FAILED" }, data: { deliveryStatus: "PENDING", attemptCount: 0, nextAttemptAt: now, errorCode: null } });
  await refreshReportStatus(weeklyReportId);
  return requeued.count;
}
