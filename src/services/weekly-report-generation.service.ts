import { prisma } from "../lib/prisma";
import { Prisma } from "../generated/prisma/client";
import { hasFeature } from "./entitlements.service";
import { listEligibleReportRecipients } from "./report-access.service";
import { buildWorkspaceReport, WorkspaceReport } from "./workspace-report.service";
import { deliveryMomentThisWeek, previousReportingWeek, ReportingWeek } from "../lib/zoned-time";

const SUBSCRIPTION_INCLUDE = { recipients: true, workspace: { select: { timezone: true } } } as const;

type DueSubscription = Prisma.ReportSubscriptionGetPayload<{ include: typeof SUBSCRIPTION_INCLUDE }>;

export async function generateDueWeeklyReports(now: Date = new Date()): Promise<number> {
  const subscriptions = await prisma.reportSubscription.findMany({ where: { enabled: true }, include: SUBSCRIPTION_INCLUDE, orderBy: { createdAt: "asc" } });
  let generatedCount = 0;
  for (const subscription of subscriptions) if (await generateSafely(subscription, now)) generatedCount++;
  return generatedCount;
}

async function generateSafely(subscription: DueSubscription, now: Date): Promise<boolean> {
  try { return await generateReportIfDue(subscription, now); } catch (error) {
    console.error(`[weekly-reports] Failed to generate report for workspace ${subscription.workspaceId}:`, error);
    return false;
  }
}

async function generateReportIfDue(subscription: DueSubscription, now: Date): Promise<boolean> {
  const timezone = subscription.workspace.timezone;
  if (now < deliveryMomentThisWeek(now, timezone, subscription.dayOfWeek, subscription.deliveryTime)) return false;
  if (!(await hasFeature(subscription.workspaceId, "weekly_reports"))) return false;
  const week = previousReportingWeek(now, timezone);
  const idempotencyKey = buildReportIdempotencyKey(subscription.workspaceId, week);
  if (await prisma.weeklyReport.findUnique({ where: { idempotencyKey }, select: { id: true } })) return false;
  const report = await buildWorkspaceReport(subscription.workspaceId, { start: week.start, end: week.end }, null);
  return saveReportWithDeliveries(subscription, week, idempotencyKey, report, now);
}

export function buildReportIdempotencyKey(workspaceId: string, week: ReportingWeek): string {
  return ["WORKSPACE_WEEKLY", workspaceId, week.firstDay].join(":");
}

async function saveReportWithDeliveries(subscription: DueSubscription, week: ReportingWeek, idempotencyKey: string, report: WorkspaceReport, now: Date): Promise<boolean> {
  const recipients = await authorizedRecipients(subscription);
  const deliveries = recipients.map((recipient) => ({ userId: recipient.userId, recipientEmail: recipient.email, nextAttemptAt: now }));
  const period = { periodStart: week.start, periodEnd: week.end, timezone: subscription.workspace.timezone };
  try {
    await prisma.weeklyReport.create({ data: { workspaceId: subscription.workspaceId, ...period, generatedAt: now, idempotencyKey, metrics: report as unknown as Prisma.InputJsonValue, deliveries: { create: deliveries } } });
    return true;
  } catch (error) { if (isUniqueViolation(error)) return false; throw error; }
}

async function authorizedRecipients(subscription: DueSubscription) {
  const eligibleUserIds = new Set((await listEligibleReportRecipients(subscription.workspaceId)).map((recipient) => recipient.userId));
  return subscription.recipients.filter((recipient) => recipient.userId !== null && eligibleUserIds.has(recipient.userId));
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
