import type { Request, Response } from "express";
import { runMailboxSyncCycle } from "../jobs/sync-mailboxes";
import { runWeeklyReportCycle } from "../jobs/weekly-reports";

export async function runScheduledMailboxSync(_req: Request, res: Response) {
  await runMailboxSyncCycle();
  res.json({ completed: true });
}

export async function runScheduledWeeklyReports(_req: Request, res: Response) {
  await runWeeklyReportCycle();
  res.json({ completed: true });
}
