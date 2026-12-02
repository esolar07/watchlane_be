import { prisma } from "../lib/prisma";
import { HttpError, ValidationError } from "../lib/errors";
import { parseIsoDate, parseReportingWindow } from "../lib/reporting-window";
import { previousReportingWeek } from "../lib/zoned-time";
import { assertActivePlan } from "./entitlements.service";
import { historyCutoffForWorkspace } from "./history-window.service";
import { assertCanManageReports } from "./report-access.service";
import { applyRetention, describeRetention } from "./mailbox-reporting.service";
import { buildWorkspaceReport } from "./workspace-report.service";
import { requeueFailedDeliveries } from "./report-delivery.service";
import type { Prisma, WeeklyReportStatus } from "../generated/prisma/client";
import type { ReportViewer, ReportingWindow } from "../types/reporting";

const REPORT_STATUSES: WeeklyReportStatus[] = ["GENERATED", "DELIVERED", "DELIVERY_FAILED"];
const DEFAULT_LIST_LIMIT = 50;
const MAX_LIST_LIMIT = 100;
const REPORT_SUMMARY_SELECT = { id: true, reportType: true, periodStart: true, periodEnd: true, timezone: true, generatedAt: true, status: true } as const;

type ReportQuery = Record<string, unknown>;

export async function getWorkspaceReportForPeriod(viewer: ReportViewer, query: ReportQuery) {
  await assertReportAccess(viewer);
  const requested = await resolveRequestedWindow(viewer.workspaceId, query);
  const retained = await applyRetention(viewer.workspaceId, requested);
  const report = await buildWorkspaceReport(viewer.workspaceId, retained.window, retained.cutoff);
  return { ...report, retention: describeRetention(retained) };
}

async function resolveRequestedWindow(workspaceId: string, query: ReportQuery): Promise<ReportingWindow> {
  if (query.startDate !== undefined || query.endDate !== undefined || query.period !== undefined) return parseReportingWindow(query);
  const workspace = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { timezone: true } });
  const week = previousReportingWeek(new Date(), workspace.timezone);
  return { start: week.start, end: week.end };
}

export async function listWeeklyReportSnapshots(viewer: ReportViewer, query: ReportQuery) {
  await assertReportAccess(viewer);
  const where = { ...(await retainedReportsFilter(viewer.workspaceId)), ...parseListFilters(query) };
  const reports = await prisma.weeklyReport.findMany({ where, select: REPORT_SUMMARY_SELECT, orderBy: [{ periodStart: "desc" }, { createdAt: "desc" }], take: parseLimit(query.limit) });
  return { reports };
}

export async function getWeeklyReportSnapshot(viewer: ReportViewer, reportId: string) {
  await assertReportAccess(viewer);
  const report = await prisma.weeklyReport.findFirst({ where: { id: reportId, ...(await retainedReportsFilter(viewer.workspaceId)) }, select: { ...REPORT_SUMMARY_SELECT, metrics: true } });
  if (!report) throw new HttpError(404, "Report not found");
  return { report: { ...report, deliverySummary: await summarizeDeliveries(report.id) } };
}

export async function retryReportDeliveries(viewer: ReportViewer, reportId: string) {
  await getWeeklyReportSnapshot(viewer, reportId);
  const requeued = await requeueFailedDeliveries(reportId);
  return { requeued, ...(await getWeeklyReportSnapshot(viewer, reportId)) };
}

async function assertReportAccess(viewer: ReportViewer): Promise<void> {
  assertCanManageReports(viewer);
  await assertActivePlan(viewer.workspaceId);
}

async function retainedReportsFilter(workspaceId: string): Promise<Prisma.WeeklyReportWhereInput> {
  const cutoff = await historyCutoffForWorkspace(workspaceId);
  return cutoff ? { workspaceId, periodStart: { gte: cutoff } } : { workspaceId };
}

function parseListFilters(query: ReportQuery): Prisma.WeeklyReportWhereInput {
  const filters: Prisma.WeeklyReportWhereInput = {};
  if (query.status !== undefined) filters.status = parseStatus(query.status);
  if (query.startDate !== undefined) filters.periodStart = { gte: parseIsoDate(query.startDate, "startDate") };
  if (query.endDate !== undefined) filters.periodEnd = { lte: parseIsoDate(query.endDate, "endDate") };
  return filters;
}

function parseStatus(value: unknown): WeeklyReportStatus {
  if (!REPORT_STATUSES.includes(value as WeeklyReportStatus)) throw new ValidationError(`status must be one of ${REPORT_STATUSES.join(", ")}`);
  return value as WeeklyReportStatus;
}

function parseLimit(value: unknown): number {
  if (value === undefined) return DEFAULT_LIST_LIMIT;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) throw new ValidationError(`limit must be an integer between 1 and ${MAX_LIST_LIMIT}`);
  return limit;
}

async function summarizeDeliveries(weeklyReportId: string) {
  const grouped = await prisma.reportDelivery.groupBy({ by: ["deliveryStatus"], where: { weeklyReportId }, _count: { _all: true } });
  const countOf = (status: string) => grouped.find((group) => group.deliveryStatus === status)?._count._all ?? 0;
  return { sent: countOf("SENT"), pending: countOf("PENDING"), failed: countOf("FAILED") };
}
