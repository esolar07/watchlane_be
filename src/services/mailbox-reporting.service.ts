import { prisma } from "../lib/prisma";
import { HttpError } from "../lib/errors";
import { assertActivePlan, assertFeature, hasFeature } from "./entitlements.service";
import { listEffectiveMonitoredFolders } from "./folder-monitoring.service";
import { clampStartToCutoff, historyCutoffForWorkspace } from "./history-window.service";
import { findAccessibleMailbox, listAccessibleMailboxes } from "./report-access.service";
import { loadLiveMailboxStatuses } from "./live-mailbox-status.service";
import { diffSlaMetrics, emptySlaMetrics, querySlaMetricsByMailbox, querySlaMetricsTotal, querySlaMetricsTrend, TrendGranularity } from "./sla-metrics.service";
import { previousWindowOf } from "../lib/reporting-window";
import { MILLISECONDS_PER_DAY } from "../lib/time";
import type { LiveMailboxStatus, MailboxType, PeriodComparison, ReportMailbox, ReportViewer, ReportingWindow, SlaMetrics, TrendPoint } from "../types/reporting";

const DAILY_TREND_MAX_DAYS = 31;
const REPORT_FOLDER_SELECT = { id: true, name: true, path: true } as const;

interface ReportFolder {
  id: string;
  name: string;
  path: string;
}

export interface RetainedWindow {
  window: ReportingWindow;
  requestedStart: Date;
  clampedByRetention: boolean;
  cutoff: Date | null;
}

interface MailboxSummary {
  mailbox: ReportMailbox;
  metrics: SlaMetrics;
  live: LiveMailboxStatus;
}

export async function getMailboxReportList(viewer: ReportViewer, requested: ReportingWindow, mailboxType?: MailboxType) {
  await assertActivePlan(viewer.workspaceId);
  const retained = await applyRetention(viewer.workspaceId, requested);
  const mailboxes = await listAccessibleMailboxes(viewer, mailboxType);
  const ids = mailboxes.map((mailbox) => mailbox.id);
  const [summaries, totals] = await Promise.all([summarizeMailboxes(mailboxes, retained.window), querySlaMetricsTotal(ids, retained.window)]);
  return { period: retained.window, retention: describeRetention(retained), totals, mailboxes: summaries };
}

export async function getMailboxReportDetail(viewer: ReportViewer, mailboxId: string, requested: ReportingWindow, folderId?: string) {
  await assertActivePlan(viewer.workspaceId);
  const mailbox = await findAccessibleMailbox(viewer, mailboxId);
  const folder = folderId ? await findReportableFolder(viewer.workspaceId, mailbox.id, folderId) : null;
  const retained = await applyRetention(viewer.workspaceId, requested);
  const [metrics, liveById, levels] = await Promise.all([querySlaMetricsTotal([mailbox.id], retained.window, folder?.id), loadLiveMailboxStatuses([mailbox.id]), loadReportingLevels(viewer.workspaceId)]);
  const extras = levels.fullReporting ? await loadFullReportingExtras(mailbox.id, retained, folder?.id) : { trends: null, comparison: null };
  const folders = levels.folderMonitoring && !folder ? await buildFolderBreakdown(mailbox.id, retained.window) : null;
  return { mailbox, folder, metrics, live: liveById.get(mailbox.id)!, period: retained.window, retention: describeRetention(retained), reportingLevel: levels.fullReporting ? "full" : "basic", ...extras, folders };
}

async function loadReportingLevels(workspaceId: string) {
  const [fullReporting, folderMonitoring] = await Promise.all([hasFeature(workspaceId, "mailbox_reporting_full"), hasFeature(workspaceId, "folder_monitoring")]);
  return { fullReporting, folderMonitoring };
}

async function findReportableFolder(workspaceId: string, mailboxId: string, folderId: string): Promise<ReportFolder> {
  await assertFeature(workspaceId, "folder_monitoring");
  const folder = await prisma.emailFolder.findFirst({ where: { id: folderId, emailAccountId: mailboxId }, select: REPORT_FOLDER_SELECT });
  if (!folder) throw new HttpError(404, "Folder not found");
  return folder;
}

async function buildFolderBreakdown(mailboxId: string, window: ReportingWindow) {
  const folders = (await listEffectiveMonitoredFolders(mailboxId)).filter((folder) => folder.systemKind !== "SENT_ITEMS");
  return Promise.all(folders.map(async (folder) => ({ folder: { id: folder.id, name: folder.name, path: folder.path }, metrics: await querySlaMetricsTotal([mailboxId], window, folder.id) })));
}

async function summarizeMailboxes(mailboxes: ReportMailbox[], window: ReportingWindow): Promise<MailboxSummary[]> {
  const ids = mailboxes.map((mailbox) => mailbox.id);
  const [metricsById, liveById] = await Promise.all([querySlaMetricsByMailbox(ids, window), loadLiveMailboxStatuses(ids)]);
  return mailboxes.map((mailbox) => ({ mailbox, metrics: metricsById.get(mailbox.id) ?? emptySlaMetrics(), live: liveById.get(mailbox.id)! }));
}

export async function applyRetention(workspaceId: string, requested: ReportingWindow): Promise<RetainedWindow> {
  const cutoff = await historyCutoffForWorkspace(workspaceId);
  const start = clampStartToCutoff(requested.start, cutoff);
  const window = { start: start < requested.end ? start : requested.end, end: requested.end };
  return { window, requestedStart: requested.start, clampedByRetention: start > requested.start, cutoff };
}

export function describeRetention(retained: RetainedWindow) {
  return { requestedStart: retained.requestedStart, earliestAvailable: retained.cutoff, clampedByRetention: retained.clampedByRetention };
}

async function loadFullReportingExtras(mailboxId: string, retained: RetainedWindow, folderId?: string): Promise<{ trends: TrendPoint[]; comparison: PeriodComparison | null }> {
  const granularity = chooseTrendGranularity(retained.window);
  const [trends, comparison] = await Promise.all([querySlaMetricsTrend([mailboxId], retained.window, granularity, folderId), buildPeriodComparison([mailboxId], retained.window, retained.cutoff, folderId)]);
  return { trends, comparison };
}

function chooseTrendGranularity(window: ReportingWindow): TrendGranularity {
  const spanDays = (window.end.getTime() - window.start.getTime()) / MILLISECONDS_PER_DAY;
  return spanDays <= DAILY_TREND_MAX_DAYS ? "day" : "week";
}

export function retainedPreviousWindow(window: ReportingWindow, cutoff: Date | null): ReportingWindow | null {
  const previous = previousWindowOf(window);
  if (cutoff && previous.end <= cutoff) return null;
  return { start: clampStartToCutoff(previous.start, cutoff), end: previous.end };
}

export async function buildPeriodComparison(mailboxIds: string[], window: ReportingWindow, cutoff: Date | null, folderId?: string): Promise<PeriodComparison | null> {
  const previous = retainedPreviousWindow(window, cutoff);
  if (!previous) return null;
  const [current, prior] = await Promise.all([querySlaMetricsTotal(mailboxIds, window, folderId), querySlaMetricsTotal(mailboxIds, previous, folderId)]);
  return { window: previous, metrics: prior, change: diffSlaMetrics(current, prior) };
}
