import { prisma } from "../lib/prisma";
import { Prisma } from "../generated/prisma/client";
import { buildWorkspaceReport } from "../services/workspace-report.service";
import { buildReportIdempotencyKey } from "../services/weekly-report-generation.service";
import { previousReportingWeek, ReportingWeek } from "../lib/zoned-time";
import { MILLISECONDS_PER_DAY } from "../lib/time";

const OWNER_EMAIL = process.argv.find((arg) => arg.includes("@")) ?? "wl_test_acct_2@outlook.com";
const WEEKS_TO_SEED = 8;
const DELIVERY_OFFSET_MS = 8 * 60 * 60 * 1000;

async function main(): Promise<void> {
  const workspaces = await prisma.workspace.findMany({ where: { owner: { email: OWNER_EMAIL } }, select: { id: true, timezone: true } });
  for (const workspace of workspaces) await seedWorkspaceReports(workspace.id, workspace.timezone);
  console.log(`[demo-weekly] Seeded ${WEEKS_TO_SEED} week(s) of reports for ${workspaces.length} workspace(s) owned by ${OWNER_EMAIL}`);
}

async function seedWorkspaceReports(workspaceId: string, timezone: string): Promise<void> {
  for (let weeksBack = 0; weeksBack < WEEKS_TO_SEED; weeksBack++) {
    const week = previousReportingWeek(new Date(Date.now() - weeksBack * 7 * MILLISECONDS_PER_DAY), timezone);
    await upsertReportSnapshot(workspaceId, timezone, week);
  }
}

async function upsertReportSnapshot(workspaceId: string, timezone: string, week: ReportingWeek): Promise<void> {
  const report = await buildWorkspaceReport(workspaceId, { start: week.start, end: week.end }, null);
  const metrics = report as unknown as Prisma.InputJsonValue;
  const idempotencyKey = buildReportIdempotencyKey(workspaceId, week);
  const generatedAt = new Date(week.end.getTime() + DELIVERY_OFFSET_MS);
  const period = { timezone, periodStart: week.start, periodEnd: week.end };
  await prisma.weeklyReport.upsert({ where: { idempotencyKey }, create: { workspaceId, ...period, idempotencyKey, generatedAt, metrics }, update: { ...period, generatedAt, metrics } });
}

main()
  .catch((error) => { console.error("[demo-weekly] Failed:", error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
