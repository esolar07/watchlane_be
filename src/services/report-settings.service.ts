import { prisma } from "../lib/prisma";
import { ValidationError } from "../lib/errors";
import { assertFeature, hasFeature } from "./entitlements.service";
import { assertCanManageReports, EligibleRecipient, listEligibleReportRecipients } from "./report-access.service";
import { parseReportSettingsInput, ReportSettingsInput } from "../lib/report-settings-input";
import type { Prisma } from "../generated/prisma/client";
import type { ReportViewer } from "../types/reporting";

export const WORKSPACE_WEEKLY = "WORKSPACE_WEEKLY" as const;
const DEFAULT_SCHEDULE = { dayOfWeek: 1, deliveryTime: "08:00" };

type TransactionClient = Prisma.TransactionClient;
type ReportRecipientRow = { userId: string | null; email: string };

export function workspaceReportSubscriptionKey(workspaceId: string) {
  return { workspaceId_reportType: { workspaceId, reportType: WORKSPACE_WEEKLY } };
}

export async function getReportSettings(viewer: ReportViewer) {
  assertCanManageReports(viewer);
  const [subscription, workspace, eligibleRecipients, weeklyReportsAvailable] = await Promise.all([
    prisma.reportSubscription.findUnique({ where: workspaceReportSubscriptionKey(viewer.workspaceId), include: { recipients: { orderBy: { createdAt: "asc" } } } }),
    prisma.workspace.findUniqueOrThrow({ where: { id: viewer.workspaceId }, select: { timezone: true } }),
    listEligibleReportRecipients(viewer.workspaceId),
    hasFeature(viewer.workspaceId, "weekly_reports"),
  ]);
  const recipients: ReportRecipientRow[] = subscription ? subscription.recipients : eligibleRecipients;
  const schedule = subscription ? { dayOfWeek: subscription.dayOfWeek, deliveryTime: subscription.deliveryTime } : DEFAULT_SCHEDULE;
  return { weeklyReportsAvailable, enabled: subscription?.enabled ?? false, ...schedule, timezone: workspace.timezone, recipients: recipients.map(toRecipientView), eligibleRecipients };
}

function toRecipientView(recipient: ReportRecipientRow) {
  return { userId: recipient.userId, email: recipient.email };
}

export async function updateReportSettings(viewer: ReportViewer, body: unknown) {
  assertCanManageReports(viewer);
  const input = parseReportSettingsInput(body);
  if (input.enabled === true) await assertFeature(viewer.workspaceId, "weekly_reports");
  const eligibleRecipients = await listEligibleReportRecipients(viewer.workspaceId);
  const recipients = input.recipientUserIds ? selectAuthorizedRecipients(input.recipientUserIds, eligibleRecipients) : undefined;
  await prisma.$transaction((tx) => saveReportSettings(tx, viewer.workspaceId, input, recipients ?? eligibleRecipients, recipients !== undefined));
  return getReportSettings(viewer);
}

function selectAuthorizedRecipients(userIds: string[], eligible: EligibleRecipient[]): EligibleRecipient[] {
  const unauthorizedUserIds = userIds.filter((userId) => !eligible.some((recipient) => recipient.userId === userId));
  if (unauthorizedUserIds.length > 0) throw new ValidationError("Recipients must be workspace owners or admins", { unauthorizedUserIds });
  return eligible.filter((recipient) => userIds.includes(recipient.userId));
}

async function saveReportSettings(tx: TransactionClient, workspaceId: string, input: ReportSettingsInput, recipients: EligibleRecipient[], recipientsChanged: boolean): Promise<void> {
  if (input.timezone) await tx.workspace.update({ where: { id: workspaceId }, data: { timezone: input.timezone } });
  const existing = await tx.reportSubscription.findUnique({ where: workspaceReportSubscriptionKey(workspaceId), select: { id: true } });
  const schedule = { enabled: input.enabled, dayOfWeek: input.dayOfWeek, deliveryTime: input.deliveryTime };
  const subscription = existing
    ? await tx.reportSubscription.update({ where: { id: existing.id }, data: schedule })
    : await tx.reportSubscription.create({ data: { workspaceId, reportType: WORKSPACE_WEEKLY, ...DEFAULT_SCHEDULE, ...withoutUndefined(schedule) } });
  if (!existing || recipientsChanged) await replaceRecipients(tx, subscription.id, recipients);
}

async function replaceRecipients(tx: TransactionClient, subscriptionId: string, recipients: EligibleRecipient[]): Promise<void> {
  await tx.reportRecipient.deleteMany({ where: { subscriptionId } });
  await tx.reportRecipient.createMany({ data: recipients.map((recipient) => ({ subscriptionId, userId: recipient.userId, email: recipient.email })) });
}

function withoutUndefined<T extends object>(values: T): Partial<T> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined)) as Partial<T>;
}
