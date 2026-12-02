import { ValidationError } from "./errors";
import { MILLISECONDS_PER_DAY } from "./time";
import type { ReportingWindow } from "../types/reporting";

const PERIOD_PRESET_DAYS: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90 };
const DEFAULT_PERIOD = "30d";

interface WindowQuery {
  startDate?: unknown;
  endDate?: unknown;
  period?: unknown;
}

export function parseReportingWindow(query: WindowQuery, now: Date = new Date()): ReportingWindow {
  if (query.startDate === undefined && query.endDate === undefined) return presetWindow(query.period, now);
  const start = parseIsoDate(query.startDate, "startDate");
  const end = parseIsoDate(query.endDate, "endDate");
  if (start >= end) throw new ValidationError("startDate must be before endDate");
  return { start, end };
}

function presetWindow(period: unknown, now: Date): ReportingWindow {
  const days = PERIOD_PRESET_DAYS[typeof period === "string" ? period : DEFAULT_PERIOD];
  if (!days) throw new ValidationError(`period must be one of ${Object.keys(PERIOD_PRESET_DAYS).join(", ")}`);
  return { start: new Date(now.getTime() - days * MILLISECONDS_PER_DAY), end: now };
}

export function parseIsoDate(value: unknown, field: string): Date {
  if (typeof value !== "string") throw new ValidationError(`${field} is required`);
  const parsed = new Date(value);
  if (isNaN(parsed.getTime())) throw new ValidationError(`${field} must be an ISO-8601 date`);
  return parsed;
}

export function previousWindowOf(window: ReportingWindow): ReportingWindow {
  const lengthMs = window.end.getTime() - window.start.getTime();
  return { start: new Date(window.start.getTime() - lengthMs), end: window.start };
}
