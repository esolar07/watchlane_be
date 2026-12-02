import { escapeHtml } from "./fill-template";
import type { AttentionNotice, KpiCard, MailboxRow, Tone } from "./weekly-report-content";

const TONE_COLORS: Record<Tone, string> = { good: "#1c8a4e", bad: "#c2410c", neutral: "#5b667a" };
const FONT = "font-family:Arial,Helvetica,sans-serif;";
const SECTION_TITLE_STYLE = `${FONT}font-size:13px;line-height:18px;font-weight:bold;letter-spacing:1.2px;text-transform:uppercase;color:#0f1b3d;`;
const HEADER_CELL_STYLE = `${FONT}font-size:10.5px;font-weight:bold;letter-spacing:.8px;text-transform:uppercase;color:#5b667a;`;
const BODY_CELL_STYLE = `border-top:1px solid #e3e7ee;${FONT}font-size:14px;color:#0f1b3d;`;

export function renderKpiCards(cards: KpiCard[]): string {
  const rows: string[] = [];
  for (let index = 0; index < cards.length; index += 2) rows.push(`<tr>${cards.slice(index, index + 2).map(renderKpiCard).join("")}</tr>`);
  return rows.join("");
}

function renderKpiCard(card: KpiCard): string {
  const content = `<div style="font-size:11px;line-height:14px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:#5b667a;">${escapeHtml(card.label)}</div><div class="kv" style="font-size:32px;line-height:38px;font-weight:bold;color:#0f1b3d;letter-spacing:-0.5px;padding-top:6px;">${escapeHtml(card.value)}</div><div style="font-size:12px;line-height:17px;color:${TONE_COLORS[card.tone]};padding-top:4px;">${escapeHtml(card.change)}</div>`;
  return `<td width="50%" valign="top" height="124" style="height:124px;padding:0 5px 10px 5px;"><table role="presentation" width="100%" height="100%" cellpadding="0" cellspacing="0" border="0" style="height:100%;"><tbody><tr><td class="kc" valign="top" height="124" bgcolor="#f5f7fb" style="background:#f5f7fb;border:1px solid #e3e7ee;border-radius:8px;padding:16px 16px 14px 16px;${FONT}">${content}</td></tr></tbody></table></td>`;
}

export function renderMailboxSection(rows: MailboxRow[]): string {
  if (rows.length === 0) return "";
  const intro = `<div style="${SECTION_TITLE_STYLE}">Mailbox performance</div><div style="${FONT}font-size:13px;line-height:20px;color:#5b667a;padding-top:4px;">See how each connected mailbox performed this week.</div>`;
  return `<tr><td class="p" style="padding:18px 32px 0 32px;">${intro}<div class="dsk" style="padding-top:14px;">${renderMailboxTable(rows)}</div><div class="mob">${rows.map(renderMailboxCard).join("")}</div></td></tr>`;
}

function renderMailboxTable(rows: MailboxRow[]): string {
  const headings = ["SLA", "First response", "Breaches", "Trend"].map((heading) => `<td align="right" style="padding:0 8px 8px 8px;${HEADER_CELL_STYLE}">${heading}</td>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tbody><tr><td align="left" style="padding:0 8px 8px 0px;${HEADER_CELL_STYLE}">Mailbox</td>${headings}</tr>${rows.map(renderMailboxTableRow).join("")}</tbody></table>`;
}

function renderMailboxTableRow(row: MailboxRow): string {
  const valueCells = [row.sla, row.firstResponse, row.breaches].map((value) => `<td align="right" style="padding:12px 8px;${BODY_CELL_STYLE}">${escapeHtml(value)}</td>`).join("");
  const trendCell = `<td align="right" style="padding:12px 0 12px 8px;border-top:1px solid #e3e7ee;${FONT}font-size:12px;font-weight:bold;color:${TONE_COLORS[row.trendTone]};white-space:nowrap;">${escapeHtml(row.trendLabel)}</td>`;
  return `<tr><td style="padding:12px 8px 12px 0;${BODY_CELL_STYLE}font-weight:bold;">${escapeHtml(row.name)}</td>${valueCells}${trendCell}</tr>`;
}

function renderMailboxCard(row: MailboxRow): string {
  const heading = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tbody><tr><td style="font-size:14px;font-weight:bold;color:#0f1b3d;">${escapeHtml(row.name)}</td><td align="right" style="font-size:12px;font-weight:bold;color:${TONE_COLORS[row.trendTone]};white-space:nowrap;">${escapeHtml(row.trendLabel)}</td></tr></tbody></table>`;
  const stats = [["SLA", row.sla], ["First response", row.firstResponse], ["Breaches", row.breaches]].map(([label, value]) => `<td width="33%" style="${FONT}"><div style="font-size:10px;letter-spacing:.8px;text-transform:uppercase;color:#5b667a;">${label}</div><div style="font-size:15px;font-weight:bold;color:#0f1b3d;padding-top:2px;">${escapeHtml(value)}</div></td>`).join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:10px;"><tbody><tr><td bgcolor="#f5f7fb" style="background:#f5f7fb;border:1px solid #e3e7ee;border-radius:8px;padding:12px 14px;${FONT}">${heading}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;"><tbody><tr>${stats}</tr></tbody></table></td></tr></tbody></table>`;
}

export function renderAttentionSection(attention: AttentionNotice | null): string {
  if (!attention) return "";
  const message = `The ${attention.mailboxName} mailbox recorded the highest number of SLA breaches this week, with ${attention.breachedConversations} ${attention.breachedConversations === 1 ? "conversation" : "conversations"} missing their response target.`;
  const card = `<div style="font-size:16px;line-height:22px;font-weight:bold;color:#0f1b3d;">${escapeHtml(attention.mailboxName)} Inbox</div><div style="font-size:14px;line-height:22px;color:#3d4659;padding-top:6px;">${escapeHtml(message)}</div><div style="font-size:13px;line-height:20px;color:#8a4b00;padding-top:10px;"><b>Suggested action:</b> Review response coverage and outstanding conversations.</div>`;
  return `<tr><td class="p" style="padding:26px 32px 0 32px;"><div style="${SECTION_TITLE_STYLE}">Needs attention</div><div style="padding-top:12px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tbody><tr><td bgcolor="#fff6ec" style="background:#fff6ec;border:1px solid #f3d9b6;border-radius:8px;padding:16px 18px;${FONT}">${card}</td></tr></tbody></table></div></td></tr>`;
}

export function renderHighlightsSection(highlights: string[]): string {
  if (highlights.length === 0) return "";
  const items = highlights.map((highlight) => `<tr><td width="18" valign="top" style="padding:6px 0;${FONT}font-size:14px;color:#2cc4f0;">•</td><td style="padding:6px 0;${FONT}font-size:14px;line-height:21px;color:#3d4659;">${escapeHtml(highlight)}</td></tr>`).join("");
  return `<tr><td class="p" style="padding:26px 32px 0 32px;"><div style="${SECTION_TITLE_STYLE}">This week at a glance</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="padding-top:6px;"><tbody>${items}</tbody></table></td></tr>`;
}
