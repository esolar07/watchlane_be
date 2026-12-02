import type { Request, Response } from "express";
import { getMailboxReportDetail, getMailboxReportList } from "../services/mailbox-reporting.service";
import { getReportSettings, updateReportSettings } from "../services/report-settings.service";
import { getWeeklyReportSnapshot, getWorkspaceReportForPeriod, listWeeklyReportSnapshots, retryReportDeliveries } from "../services/weekly-report-query.service";
import { parseReportingWindow } from "../lib/reporting-window";
import { ValidationError } from "../lib/errors";
import type { MailboxType, ReportViewer } from "../types/reporting";

const MAILBOX_TYPES: MailboxType[] = ["shared", "personal"];

function reportViewerOf(req: Request): ReportViewer {
  return { userId: req.user!.userId, workspaceId: req.workspace!.workspaceId, role: req.workspace!.role };
}

function parseMailboxType(value: unknown): MailboxType | undefined {
  if (value === undefined) return undefined;
  if (!MAILBOX_TYPES.includes(value as MailboxType)) throw new ValidationError(`mailboxType must be one of ${MAILBOX_TYPES.join(", ")}`);
  return value as MailboxType;
}

export async function listMailboxReports(req: Request, res: Response) {
  const window = parseReportingWindow(req.query);
  res.json(await getMailboxReportList(reportViewerOf(req), window, parseMailboxType(req.query.mailboxType)));
}

export async function getMailboxReport(req: Request<{ mailboxId: string }>, res: Response) {
  const window = parseReportingWindow(req.query);
  const folderId = typeof req.query.folderId === "string" ? req.query.folderId : undefined;
  res.json(await getMailboxReportDetail(reportViewerOf(req), req.params.mailboxId, window, folderId));
}

export async function getWorkspaceWeeklyReport(req: Request, res: Response) {
  res.json(await getWorkspaceReportForPeriod(reportViewerOf(req), req.query));
}

export async function listWeeklyReportSnapshotsEndpoint(req: Request, res: Response) {
  res.json(await listWeeklyReportSnapshots(reportViewerOf(req), req.query));
}

export async function getWeeklyReportSnapshotEndpoint(req: Request<{ reportId: string }>, res: Response) {
  res.json(await getWeeklyReportSnapshot(reportViewerOf(req), req.params.reportId));
}

export async function retryWeeklyReportDeliveries(req: Request<{ reportId: string }>, res: Response) {
  res.json(await retryReportDeliveries(reportViewerOf(req), req.params.reportId));
}

export async function getReportSettingsEndpoint(req: Request, res: Response) {
  res.json(await getReportSettings(reportViewerOf(req)));
}

export async function updateReportSettingsEndpoint(req: Request, res: Response) {
  res.json(await updateReportSettings(reportViewerOf(req), req.body));
}
