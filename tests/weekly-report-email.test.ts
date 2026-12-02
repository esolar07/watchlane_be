import { describe, expect, it } from "vitest";
import { buildWeeklyEmailContent, formatPeriodLabel, mailboxDisplayName } from "../src/lib/email-templates/weekly-report-content";
import { buildWeeklyReportEmail } from "../src/lib/email-templates/weekly-report";
import { emptySlaMetrics } from "../src/services/sla-metrics.service";
import type { MailboxPerformance, WorkspaceReport } from "../src/services/workspace-report.service";
import type { SlaMetrics } from "../src/types/reporting";

const LINKS = { reportUrl: "https://app.test/reports/weekly/rpt_1", settingsUrl: "https://app.test/reports/settings" };

function metrics(overrides: Partial<SlaMetrics>): SlaMetrics {
  return { ...emptySlaMetrics(), ...overrides };
}

function mailbox(emailAddress: string, current: Partial<SlaMetrics>, trend: MailboxPerformance["trend"]): MailboxPerformance {
  const reportMailbox = { id: emailAddress, emailAddress, ownerName: "Shared mailbox", mailboxType: "shared" as const, teamId: "team", teamName: "Team" };
  return { mailbox: reportMailbox, metrics: metrics(current), previousMetrics: null, trend };
}

function sampleReport(): WorkspaceReport {
  const current = metrics({ conversationsReceived: 1248, slaCompliancePercent: 94.2, breachedConversations: 72, averageFirstResponseSeconds: 18 * 60, pendingCycles: 3 });
  const previous = metrics({ conversationsReceived: 1156, slaCompliancePercent: 91.8, breachedConversations: 84, averageFirstResponseSeconds: 21 * 60 });
  const change = { conversationsReceived: 92, conversationsResponded: null, slaCompliancePercent: 2.4, breachedConversations: -12, averageFirstResponseSeconds: -180, averageBreachDurationSeconds: null };
  const mailboxes = [mailbox("support@acme.test", { slaCompliancePercent: 96.1, breachedConversations: 24, averageFirstResponseSeconds: 840 }, "improving"), mailbox("sales@acme.test", { slaCompliancePercent: 91.4, breachedConversations: 31, averageFirstResponseSeconds: 1320 }, "declining")];
  const period = { start: "2026-11-02T05:00:00.000Z", end: "2026-11-09T05:00:00.000Z", firstDay: "2026-11-02", lastDay: "2026-11-08", timezone: "America/New_York" };
  return { reportType: "WORKSPACE_WEEKLY", workspace: { id: "ws", name: "Acme Inc" }, period, metrics: current, previousPeriod: { window: { start: new Date(), end: new Date() }, metrics: previous, change }, mailboxes };
}

describe("weekly report email content", () => {
  it("describes week-over-week changes with the right tone", () => {
    const { kpis } = buildWeeklyEmailContent(sampleReport());
    expect(kpis).toEqual([
      { label: "SLA compliance", value: "94.2%", change: "▲ +2.4 percentage points vs. previous week", tone: "good" },
      { label: "SLA breaches", value: "72", change: "▼ 12 fewer than previous week", tone: "good" },
      { label: "Avg. first response", value: "18 min", change: "▼ 3 minutes faster than previous week", tone: "good" },
      { label: "Conversations received", value: "1,248", change: "▲ 8% increase vs. previous week", tone: "neutral" },
    ]);
  });

  it("flags the mailbox with the most breaches and summarizes the week", () => {
    const content = buildWeeklyEmailContent(sampleReport());
    expect(content.attention).toEqual({ mailboxName: "Sales", breachedConversations: 31 });
    expect(content.preheader).toBe("SLA compliance 94.2%, 72 breaches. Sales needs attention this week.");
    expect(content.highlights).toEqual([
      "SLA compliance improved by 2.4 percentage points.",
      "Average first response time improved by 3 minutes.",
      "Sales recorded the highest number of SLA breaches.",
    ]);
    expect(content.mailboxes.map((row) => [row.name, row.trendLabel])).toEqual([["Support", "▲ Improving"], ["Sales", "▼ Declining"]]);
  });

  it("names mailboxes after their address", () => {
    expect(mailboxDisplayName("customer.success@acme.com")).toBe("Customer Success");
    expect(mailboxDisplayName("sales-team@acme.com")).toBe("Sales Team");
  });

  it("handles a first week with no comparison and no breaches", () => {
    const report = { ...sampleReport(), previousPeriod: null, metrics: metrics({ conversationsReceived: 4, slaCompliancePercent: 100 }), mailboxes: [mailbox("support@acme.test", { slaCompliancePercent: 100 }, "insufficient_data")] };
    const content = buildWeeklyEmailContent(report);
    expect(content.kpis.every((kpi) => kpi.change === "No previous-week data")).toBe(true);
    expect(content.attention).toBeNull();
    expect(content.mailboxes[0].trendLabel).toBe("—");
  });

  it("formats periods that span two years", () => {
    expect(formatPeriodLabel("2026-12-28", "2027-01-03")).toBe("Dec 28, 2026 – Jan 3, 2027");
  });

  it("escapes workspace and mailbox names in the HTML", () => {
    const report = sampleReport();
    report.workspace.name = "<script>alert(1)</script>";
    report.mailboxes[0].mailbox.emailAddress = "x\"><img src=x>@acme.test";
    const { html } = buildWeeklyReportEmail(report, LINKS);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).not.toContain("<img src=x>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("links to the report and the reporting settings", () => {
    const { html, subject } = buildWeeklyReportEmail(sampleReport(), LINKS);
    expect(subject).toBe("Your Watchlane Weekly Report");
    expect(html).toContain('href="https://app.test/reports/weekly/rpt_1"');
    expect(html).toContain('href="https://app.test/reports/settings"');
    expect(html).not.toContain("<!--KPI_CARDS-->");
  });

  it("links the dark-background PNG logo", () => {
    const { html } = buildWeeklyReportEmail(sampleReport(), LINKS);
    expect(html).toContain('src="https://www.watchlane.app/logo-wordmark-dark-bg.png"');
    expect(html).not.toContain(".svg");
  });
});
