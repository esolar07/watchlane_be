import { formatDuration } from "../time";
import type { MailboxPerformance, MailboxTrend, WorkspaceReport } from "../../services/workspace-report.service";
import type { MetricChange, SlaMetrics } from "../../types/reporting";

export type Tone = "good" | "bad" | "neutral";
type BetterDirection = "higher" | "lower" | "neither";

export interface KpiCard {
  label: string;
  value: string;
  change: string;
  tone: Tone;
}

export interface MailboxRow {
  name: string;
  sla: string;
  firstResponse: string;
  breaches: string;
  trendLabel: string;
  trendTone: Tone;
}

export interface AttentionNotice {
  mailboxName: string;
  breachedConversations: number;
}

export interface WeeklyEmailContent {
  workspaceName: string;
  periodLabel: string;
  preheader: string;
  kpis: KpiCard[];
  mailboxes: MailboxRow[];
  attention: AttentionNotice | null;
  highlights: string[];
}

const TREND_LABELS: Record<MailboxTrend, { label: string; tone: Tone }> = {
  improving: { label: "▲ Improving", tone: "good" },
  declining: { label: "▼ Declining", tone: "bad" },
  steady: { label: "● Steady", tone: "neutral" },
  insufficient_data: { label: "—", tone: "neutral" },
};

export function buildWeeklyEmailContent(report: WorkspaceReport): WeeklyEmailContent {
  const attention = findMailboxNeedingAttention(report.mailboxes);
  const change = report.previousPeriod?.change ?? null;
  const kpis = buildKpiCards(report.metrics, change, report.previousPeriod?.metrics ?? null);
  const preheader = `SLA compliance ${formatPercent(report.metrics.slaCompliancePercent)}, ${pluralize(report.metrics.breachedConversations, "breach", "breaches")}.${attention ? ` ${attention.mailboxName} needs attention this week.` : ""}`;
  return { workspaceName: report.workspace.name, periodLabel: formatPeriodLabel(report.period.firstDay, report.period.lastDay), preheader, kpis, mailboxes: report.mailboxes.map(toMailboxRow), attention, highlights: buildHighlights(report, change, attention) };
}

function buildKpiCards(metrics: SlaMetrics, change: MetricChange | null, previous: SlaMetrics | null): KpiCard[] {
  return [
    { label: "SLA compliance", value: formatPercent(metrics.slaCompliancePercent), ...describeDelta(change?.slaCompliancePercent, (amount, up) => `${up ? "+" : "-"}${amount} percentage points vs. previous week`, "higher") },
    { label: "SLA breaches", value: formatCount(metrics.breachedConversations), ...describeDelta(change?.breachedConversations, (amount, up) => `${amount} ${up ? "more" : "fewer"} than previous week`, "lower") },
    { label: "Avg. first response", value: formatEmailDuration(metrics.averageFirstResponseSeconds), ...describeDelta(change?.averageFirstResponseSeconds, (amount, up) => `${formatDurationInWords(amount)} ${up ? "slower" : "faster"} than previous week`, "lower") },
    { label: "Conversations received", value: formatCount(metrics.conversationsReceived), ...describeDelta(change?.conversationsReceived, (amount, up) => describeVolumeChange(amount, up, previous?.conversationsReceived ?? 0), "neither") },
  ];
}

function describeDelta(delta: number | null | undefined, phrase: (amount: number, up: boolean) => string, better: BetterDirection): Pick<KpiCard, "change" | "tone"> {
  if (delta === null || delta === undefined) return { change: "No previous-week data", tone: "neutral" };
  if (delta === 0) return { change: "No change vs. previous week", tone: "neutral" };
  const up = delta > 0;
  return { change: `${up ? "▲" : "▼"} ${phrase(Math.abs(delta), up)}`, tone: toneFor(up, better) };
}

function toneFor(up: boolean, better: BetterDirection): Tone {
  if (better === "neither") return "neutral";
  return up === (better === "higher") ? "good" : "bad";
}

function describeVolumeChange(amount: number, up: boolean, previousCount: number): string {
  if (previousCount === 0) return `${formatCount(amount)} more than previous week`;
  return `${Math.round((amount / previousCount) * 100)}% ${up ? "increase" : "decrease"} vs. previous week`;
}

function toMailboxRow(performance: MailboxPerformance): MailboxRow {
  const trend = TREND_LABELS[performance.trend];
  const { metrics } = performance;
  return { name: mailboxDisplayName(performance.mailbox.emailAddress), sla: formatPercent(metrics.slaCompliancePercent), firstResponse: formatEmailDuration(metrics.averageFirstResponseSeconds), breaches: formatCount(metrics.breachedConversations), trendLabel: trend.label, trendTone: trend.tone };
}

export function findMailboxNeedingAttention(mailboxes: MailboxPerformance[]): AttentionNotice | null {
  const worst = mailboxes.reduce<MailboxPerformance | null>((current, candidate) => (candidate.metrics.breachedConversations > (current?.metrics.breachedConversations ?? 0) ? candidate : current), null);
  return worst ? { mailboxName: mailboxDisplayName(worst.mailbox.emailAddress), breachedConversations: worst.metrics.breachedConversations } : null;
}

function buildHighlights(report: WorkspaceReport, change: MetricChange | null, attention: AttentionNotice | null): string[] {
  if (report.metrics.conversationsReceived === 0) return ["No customer conversations were received this week."];
  const highlights = [describeComplianceHighlight(change?.slaCompliancePercent), describeResponseHighlight(change?.averageFirstResponseSeconds)];
  highlights.push(attention ? `${attention.mailboxName} recorded the highest number of SLA breaches.` : null);
  return highlights.filter((highlight): highlight is string => highlight !== null);
}

function describeComplianceHighlight(delta: number | null | undefined): string | null {
  if (delta === null || delta === undefined) return null;
  if (delta === 0) return "SLA compliance held steady.";
  return `SLA compliance ${delta > 0 ? "improved" : "declined"} by ${Math.abs(delta)} percentage points.`;
}

function describeResponseHighlight(deltaSeconds: number | null | undefined): string | null {
  if (!deltaSeconds) return null;
  return `Average first response time ${deltaSeconds < 0 ? "improved" : "slowed"} by ${formatDurationInWords(Math.abs(deltaSeconds))}.`;
}

export function formatPeriodLabel(firstDay: string, lastDay: string): string {
  const sameYear = firstDay.slice(0, 4) === lastDay.slice(0, 4);
  return `${formatCalendarDay(firstDay, !sameYear)} – ${formatCalendarDay(lastDay, true)}`;
}

function formatCalendarDay(isoDay: string, withYear: boolean): string {
  return new Date(`${isoDay}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(withYear && { year: "numeric" }), timeZone: "UTC" });
}

export function formatEmailDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : formatDuration(minutes);
}

export function formatDurationInWords(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} ${minutes === 1 ? "minute" : "minutes"}` : formatDuration(minutes);
}

export function mailboxDisplayName(emailAddress: string): string {
  const localPart = emailAddress.split("@")[0];
  const words = localPart.split(/[._+-]+/).filter(Boolean);
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ") || emailAddress;
}

function formatPercent(percent: number | null): string {
  return percent === null ? "—" : `${percent}%`;
}

function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${formatCount(count)} ${count === 1 ? singular : plural}`;
}
