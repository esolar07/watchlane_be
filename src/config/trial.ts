import { MILLISECONDS_PER_DAY } from "../lib/time";

export const TRIAL_PLAN_SLUG = "starter";
export const TRIAL_LENGTH_DAYS = 7;

export function trialEndDateFrom(startedAt: Date): Date {
  return new Date(startedAt.getTime() + TRIAL_LENGTH_DAYS * MILLISECONDS_PER_DAY);
}

export function hasTrialExpired(trialEndsAt: Date | null, now: Date = new Date()): boolean {
  return trialEndsAt !== null && trialEndsAt <= now;
}
