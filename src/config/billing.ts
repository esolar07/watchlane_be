import { config } from "./env";
import { MILLISECONDS_PER_DAY } from "../lib/time";

export const ENTERPRISE_PLAN_SLUG = "enterprise";

// Stripe statuses where the customer keeps their plan (overdue ones only until the grace period ends).
export const LIVE_SUBSCRIPTION_STATUSES = new Set(["active", "trialing", "past_due", "unpaid"]);
export const OVERDUE_SUBSCRIPTION_STATUSES = new Set(["past_due", "unpaid"]);
export const ENDED_SUBSCRIPTION_STATUSES = new Set(["canceled", "incomplete_expired", "paused"]);

export function stripePriceIdForPlan(planSlug: string): string | undefined {
  return config.stripe.priceIdsByPlanSlug[planSlug] || undefined;
}

export function planSlugForStripePrice(priceId: string): string | undefined {
  const match = Object.entries(config.stripe.priceIdsByPlanSlug).find(([, configuredPriceId]) => configuredPriceId === priceId);
  return match?.[0];
}

export function gracePeriodEndDateFrom(paymentFailedAt: Date): Date {
  return new Date(paymentFailedAt.getTime() + config.stripe.paymentGracePeriodDays * MILLISECONDS_PER_DAY);
}

export function hasGracePeriodEnded(gracePeriodEndsAt: Date | null, now: Date = new Date()): boolean {
  return gracePeriodEndsAt !== null && gracePeriodEndsAt <= now;
}
