import { ValidationError } from "./errors";
import { isValidTimeZone } from "./zoned-time";

export interface ReportSettingsInput {
  enabled?: boolean;
  recipientUserIds?: string[];
  dayOfWeek?: number;
  deliveryTime?: string;
  timezone?: string;
}

const MAX_RECIPIENTS = 50;
const DELIVERY_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseReportSettingsInput(body: unknown): ReportSettingsInput {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new ValidationError("body must be an object");
  const raw = body as Record<string, unknown>;
  return {
    enabled: optionalBoolean(raw.enabled),
    recipientUserIds: optionalRecipientIds(raw.recipientUserIds),
    dayOfWeek: optionalDayOfWeek(raw.dayOfWeek),
    deliveryTime: optionalDeliveryTime(raw.deliveryTime),
    timezone: optionalTimeZone(raw.timezone),
  };
}

function optionalBoolean(value: unknown): boolean | undefined {
  if (value !== undefined && typeof value !== "boolean") throw new ValidationError("enabled must be a boolean");
  return value;
}

function optionalRecipientIds(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string" || id.length === 0)) throw new ValidationError("recipientUserIds must be an array of user ids");
  if (value.length > MAX_RECIPIENTS) throw new ValidationError(`recipientUserIds may contain at most ${MAX_RECIPIENTS} recipients`);
  return Array.from(new Set(value as string[]));
}

function optionalDayOfWeek(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > 6) throw new ValidationError("dayOfWeek must be an integer between 0 (Sun) and 6 (Sat)");
  return value as number;
}

function optionalDeliveryTime(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !DELIVERY_TIME_PATTERN.test(value)) throw new ValidationError("deliveryTime must use 24-hour HH:MM format");
  return value;
}

function optionalTimeZone(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !isValidTimeZone(value)) throw new ValidationError("timezone must be a valid IANA time zone");
  return value;
}
