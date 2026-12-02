import { MILLISECONDS_PER_DAY } from "./time";

export interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

interface ZonedClock extends CalendarDate {
  hour: number;
  minute: number;
  second: number;
  weekday: number;
}

export interface ReportingWeek {
  start: Date;
  end: Date;
  firstDay: string;
  lastDay: string;
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const CLOCK_FIELDS = { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", weekday: "short", hourCycle: "h23" } as const;

export function isValidTimeZone(timeZone: string): boolean {
  try { new Intl.DateTimeFormat("en-US", { timeZone }); return true; } catch { return false; }
}

function readZonedClock(instant: Date, timeZone: string): ZonedClock {
  const parts = new Intl.DateTimeFormat("en-US", { ...CLOCK_FIELDS, timeZone }).formatToParts(instant);
  const valueOf = (type: string) => parts.find((part) => part.type === type)!.value;
  const numberOf = (type: string) => Number(valueOf(type));
  return { year: numberOf("year"), month: numberOf("month"), day: numberOf("day"), hour: numberOf("hour"), minute: numberOf("minute"), second: numberOf("second"), weekday: WEEKDAY_INDEX[valueOf("weekday")] };
}

function utcOffsetMilliseconds(instant: Date, timeZone: string): number {
  const clock = readZonedClock(instant, timeZone);
  const clockAsUtc = Date.UTC(clock.year, clock.month - 1, clock.day, clock.hour, clock.minute, clock.second);
  return clockAsUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

export function zonedTimeToUtc(date: CalendarDate, hour: number, minute: number, timeZone: string): Date {
  const wallClockAsUtc = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
  const firstGuess = wallClockAsUtc - utcOffsetMilliseconds(new Date(wallClockAsUtc), timeZone);
  return new Date(wallClockAsUtc - utcOffsetMilliseconds(new Date(firstGuess), timeZone));
}

export function addCalendarDays(date: CalendarDate, days: number): CalendarDate {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day) + days * MILLISECONDS_PER_DAY);
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() };
}

export function formatCalendarDate(date: CalendarDate): string {
  return [date.year, date.month, date.day].map((part, index) => String(part).padStart(index === 0 ? 4 : 2, "0")).join("-");
}

export function calendarDayOf(instant: Date, timeZone: string): string {
  return formatCalendarDate(readZonedClock(instant, timeZone));
}

function mondayOfCurrentWeek(now: Date, timeZone: string): CalendarDate {
  const clock = readZonedClock(now, timeZone);
  return addCalendarDays(clock, -((clock.weekday + 6) % 7));
}

export function previousReportingWeek(now: Date, timeZone: string): ReportingWeek {
  const currentMonday = mondayOfCurrentWeek(now, timeZone);
  const previousMonday = addCalendarDays(currentMonday, -7);
  const start = zonedTimeToUtc(previousMonday, 0, 0, timeZone);
  const end = zonedTimeToUtc(currentMonday, 0, 0, timeZone);
  return { start, end, firstDay: formatCalendarDate(previousMonday), lastDay: formatCalendarDate(addCalendarDays(currentMonday, -1)) };
}

export function deliveryMomentThisWeek(now: Date, timeZone: string, dayOfWeek: number, deliveryTime: string): Date {
  const deliveryDate = addCalendarDays(mondayOfCurrentWeek(now, timeZone), (dayOfWeek + 6) % 7);
  const [hour, minute] = deliveryTime.split(":").map(Number);
  return zonedTimeToUtc(deliveryDate, hour, minute, timeZone);
}
