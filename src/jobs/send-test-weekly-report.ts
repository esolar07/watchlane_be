import { config } from "../config/env";
import { getReportsSender, sendEmail } from "../services/email.service";
import { buildWeeklyReportEmail } from "../lib/email-templates/weekly-report";
import { emptySlaMetrics } from "../services/sla-metrics.service";
import type { MailboxPerformance, MailboxTrend, WorkspaceReport } from "../services/workspace-report.service";
import type { SlaMetrics } from "../types/reporting";

const TEST_RECIPIENT = { name: "Eddie Solar", address: "esolar07@gmail.com" };

function sampleMetrics(overrides: Partial<SlaMetrics>): SlaMetrics {
  return { ...emptySlaMetrics(), ...overrides };
}

function sampleMailbox(emailAddress: string, metrics: Partial<SlaMetrics>, trend: MailboxTrend): MailboxPerformance {
  const mailbox = { id: emailAddress, emailAddress, ownerName: "Shared mailbox", mailboxType: "shared" as const, teamId: "sample", teamName: "Sample" };
  return { mailbox, metrics: sampleMetrics(metrics), previousMetrics: null, trend };
}

function buildSampleReport(): WorkspaceReport {
  const change = { conversationsReceived: 92, conversationsResponded: null, slaCompliancePercent: 2.4, breachedConversations: -12, averageFirstResponseSeconds: -180, averageBreachDurationSeconds: null };
  const previousPeriod = { window: { start: new Date("2026-10-26T04:00:00Z"), end: new Date("2026-11-02T05:00:00Z") }, metrics: sampleMetrics({ conversationsReceived: 1156 }), change };
  const mailboxes = [sampleMailbox("support@acme.com", { slaCompliancePercent: 96.1, breachedConversations: 24, averageFirstResponseSeconds: 840 }, "improving"), sampleMailbox("sales@acme.com", { slaCompliancePercent: 91.4, breachedConversations: 31, averageFirstResponseSeconds: 1320 }, "declining"), sampleMailbox("customer.success@acme.com", { slaCompliancePercent: 95.2, breachedConversations: 17, averageFirstResponseSeconds: 960 }, "improving")];
  const period = { start: "2026-11-02T05:00:00.000Z", end: "2026-11-09T05:00:00.000Z", firstDay: "2026-11-02", lastDay: "2026-11-08", timezone: "America/New_York" };
  return { reportType: "WORKSPACE_WEEKLY", workspace: { id: "sample", name: "Acme Inc" }, period, metrics: sampleMetrics({ conversationsReceived: 1248, slaCompliancePercent: 94.2, breachedConversations: 72, averageFirstResponseSeconds: 1080, pendingCycles: 3 }), previousPeriod, mailboxes };
}

async function main(): Promise<void> {
  const links = { reportUrl: `${config.frontendUrl}/reports/weekly/sample-report`, settingsUrl: `${config.frontendUrl}/reports/settings` };
  const content = buildWeeklyReportEmail(buildSampleReport(), links);
  const result = await sendEmail({ from: getReportsSender(), to: [TEST_RECIPIENT], ...content });
  console.log("[test-weekly-report] sent:", result);
}

main().catch((err) => {
  console.error("[test-weekly-report] failed:", err);
  process.exit(1);
});
