import { prisma } from "../lib/prisma";
import { listWorkspaceMailboxes } from "./report-access.service";
import { buildPeriodComparison, retainedPreviousWindow } from "./mailbox-reporting.service";
import { emptySlaMetrics, querySlaMetricsByMailbox, querySlaMetricsTotal } from "./sla-metrics.service";
import { calendarDayOf } from "../lib/zoned-time";
import type { PeriodComparison, ReportMailbox, ReportingWindow, SlaMetrics } from "../types/reporting";

export type MailboxTrend = "improving" | "declining" | "steady" | "insufficient_data";

export interface MailboxPerformance {
  mailbox: ReportMailbox;
  metrics: SlaMetrics;
  previousMetrics: SlaMetrics | null;
  trend: MailboxTrend;
}

export interface WorkspaceReport {
  reportType: "WORKSPACE_WEEKLY";
  workspace: { id: string; name: string };
  period: { start: string; end: string; firstDay: string; lastDay: string; timezone: string };
  metrics: SlaMetrics;
  previousPeriod: PeriodComparison | null;
  mailboxes: MailboxPerformance[];
}

const TREND_THRESHOLD_POINTS = 1;

export async function buildWorkspaceReport(workspaceId: string, window: ReportingWindow, cutoff: Date | null): Promise<WorkspaceReport> {
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { id: true, name: true, timezone: true } });
  const mailboxes = await listWorkspaceMailboxes(workspaceId);
  const ids = mailboxes.map((mailbox) => mailbox.id);
  const [metrics, previousPeriod, performance] = await Promise.all([querySlaMetricsTotal(ids, window), buildPeriodComparison(ids, window, cutoff), buildMailboxPerformance(mailboxes, window, cutoff)]);
  return { reportType: "WORKSPACE_WEEKLY", workspace: { id: workspace.id, name: workspace.name }, period: describePeriod(window, workspace.timezone), metrics, previousPeriod, mailboxes: performance };
}

function describePeriod(window: ReportingWindow, timezone: string) {
  const lastInstant = new Date(window.end.getTime() - 1);
  return { start: window.start.toISOString(), end: window.end.toISOString(), firstDay: calendarDayOf(window.start, timezone), lastDay: calendarDayOf(lastInstant, timezone), timezone };
}

async function buildMailboxPerformance(mailboxes: ReportMailbox[], window: ReportingWindow, cutoff: Date | null): Promise<MailboxPerformance[]> {
  const ids = mailboxes.map((mailbox) => mailbox.id);
  const previousWindow = retainedPreviousWindow(window, cutoff);
  const [current, previous] = await Promise.all([querySlaMetricsByMailbox(ids, window), previousWindow ? querySlaMetricsByMailbox(ids, previousWindow) : null]);
  return mailboxes.map((mailbox) => toMailboxPerformance(mailbox, current.get(mailbox.id) ?? emptySlaMetrics(), previous ? previous.get(mailbox.id) ?? emptySlaMetrics() : null));
}

function toMailboxPerformance(mailbox: ReportMailbox, metrics: SlaMetrics, previousMetrics: SlaMetrics | null): MailboxPerformance {
  return { mailbox, metrics, previousMetrics, trend: classifyTrend(metrics.slaCompliancePercent, previousMetrics?.slaCompliancePercent ?? null) };
}

export function classifyTrend(currentCompliance: number | null, previousCompliance: number | null): MailboxTrend {
  if (currentCompliance === null || previousCompliance === null) return "insufficient_data";
  const change = currentCompliance - previousCompliance;
  if (change >= TREND_THRESHOLD_POINTS) return "improving";
  return change <= -TREND_THRESHOLD_POINTS ? "declining" : "steady";
}
