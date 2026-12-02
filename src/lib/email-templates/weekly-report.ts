import { EmailMessage } from "../../types/email-provider";
import { fillHtmlTemplate } from "./fill-template";
import { WEEKLY_REPORT_EMAIL_HTML } from "./weekly-report-html";
import { darkLogoUrl } from "./email-assets";
import { buildWeeklyEmailContent, WeeklyEmailContent } from "./weekly-report-content";
import { renderAttentionSection, renderHighlightsSection, renderKpiCards, renderMailboxSection } from "./weekly-report-sections";
import type { WorkspaceReport } from "../../services/workspace-report.service";

export const WEEKLY_REPORT_SUBJECT = "Your Watchlane Weekly Report";

export interface WeeklyReportLinks {
  reportUrl: string;
  settingsUrl: string;
}

export function buildWeeklyReportEmail(report: WorkspaceReport, links: WeeklyReportLinks): Omit<EmailMessage, "from" | "to"> {
  const content = buildWeeklyEmailContent(report);
  return { subject: WEEKLY_REPORT_SUBJECT, html: renderHtml(content, links, report), text: renderText(content, links) };
}

function renderHtml(content: WeeklyEmailContent, links: WeeklyReportLinks, report: WorkspaceReport): string {
  const values = { preheader: content.preheader, logo_url: darkLogoUrl(), period_label: content.periodLabel, workspace_name: content.workspaceName, report_url: links.reportUrl, settings_url: links.settingsUrl, year: report.period.lastDay.slice(0, 4) };
  return fillHtmlTemplate(WEEKLY_REPORT_EMAIL_HTML, values)
    .replace("<!--KPI_CARDS-->", () => renderKpiCards(content.kpis))
    .replace("<!--MAILBOX_SECTION-->", () => renderMailboxSection(content.mailboxes))
    .replace("<!--ATTENTION_SECTION-->", () => renderAttentionSection(content.attention))
    .replace("<!--HIGHLIGHTS_SECTION-->", () => renderHighlightsSection(content.highlights));
}

function renderText(content: WeeklyEmailContent, links: WeeklyReportLinks): string {
  const kpis = content.kpis.map((kpi) => `- ${kpi.label}: ${kpi.value} (${kpi.change})`).join("\n");
  const mailboxes = content.mailboxes.map((row) => `- ${row.name}: SLA ${row.sla}, first response ${row.firstResponse}, ${row.breaches} breaches, ${row.trendLabel}`).join("\n");
  const attention = content.attention ? `Needs attention: ${content.attention.mailboxName} had ${content.attention.breachedConversations} breached conversations. Review response coverage and outstanding conversations.` : "";
  const highlights = content.highlights.map((highlight) => `- ${highlight}`).join("\n");
  const sections = [`YOUR WEEKLY INBOX PERFORMANCE\n${content.periodLabel} · ${content.workspaceName}`, `Workspace performance\n${kpis}`, mailboxes && `Mailbox performance\n${mailboxes}`, attention, highlights && `This week at a glance\n${highlights}`, `View full report (sign-in required): ${links.reportUrl}`, `Reporting settings: ${links.settingsUrl}`];
  return sections.filter(Boolean).join("\n\n");
}
