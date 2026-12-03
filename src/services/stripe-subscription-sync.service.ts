import type Stripe from "stripe";
import { prisma } from "../lib/prisma";
import { getStripeClient } from "../lib/stripe";
import {
  ENDED_SUBSCRIPTION_STATUSES,
  LIVE_SUBSCRIPTION_STATUSES,
  OVERDUE_SUBSCRIPTION_STATUSES,
  gracePeriodEndDateFrom,
  planSlugForStripePrice,
} from "../config/billing";
import { invalidateForUser } from "./entitlements.service";
import { assignPlanToUser, removePlanFromUser } from "./plan-assignment.service";

interface TrackedSubscription { stripeSubscriptionId: string; paymentFailedAt: Date | null; gracePeriodEndsAt: Date | null }

/**
 * Re-reads the subscription from Stripe and mirrors it locally. Reading the current state (instead of
 * trusting an event payload) makes duplicate, late and out-of-order webhooks converge on the same result.
 */
export async function syncStripeSubscription(subscriptionId: string, observedAt: Date = new Date()): Promise<void> {
  const subscription = await getStripeClient().subscriptions.retrieve(subscriptionId);
  const userId = await findBillingOwnerId(subscription);
  if (!userId) return console.warn(`[billing] No Watchlane user for Stripe subscription ${subscription.id}`);
  const tracked = await prisma.subscription.findUnique({ where: { userId } });
  if (isStaleSubscription(tracked, subscription)) return;
  await saveSubscriptionMirror(userId, subscription, tracked, observedAt);
  await applySubscriptionToPlan(userId, subscription);
}

export function stripeReferenceId(reference: string | { id: string } | null): string | null {
  if (!reference) return null;
  return typeof reference === "string" ? reference : reference.id;
}

async function findBillingOwnerId(subscription: Stripe.Subscription): Promise<string | null> {
  const customerId = stripeReferenceId(subscription.customer)!;
  const byCustomer = await prisma.user.findUnique({ where: { stripeCustomerId: customerId }, select: { id: true } });
  if (byCustomer) return byCustomer.id;
  const metadataUserId = subscription.metadata?.watchlaneUserId;
  if (!metadataUserId) return null;
  const linked = await prisma.user.updateMany({ where: { id: metadataUserId, stripeCustomerId: null }, data: { stripeCustomerId: customerId } });
  return linked.count > 0 ? metadataUserId : null;
}

// A subscription the user already replaced must not overwrite the current one.
function isStaleSubscription(tracked: TrackedSubscription | null, subscription: Stripe.Subscription): boolean {
  if (!tracked || tracked.stripeSubscriptionId === subscription.id) return false;
  return !LIVE_SUBSCRIPTION_STATUSES.has(subscription.status);
}

function saveSubscriptionMirror(userId: string, subscription: Stripe.Subscription, tracked: TrackedSubscription | null, observedAt: Date) {
  const sameSubscription = tracked?.stripeSubscriptionId === subscription.id ? tracked : null;
  const cancelAtPeriodEnd = subscription.cancel_at_period_end || subscription.cancel_at !== null;
  const mirror = { stripeSubscriptionId: subscription.id, status: subscription.status, currentPeriodEnd: currentPeriodEndOf(subscription), cancelAtPeriodEnd, ...paymentFailureState(subscription.status, sameSubscription, observedAt) };
  return prisma.subscription.upsert({ where: { userId }, create: { userId, ...mirror }, update: mirror });
}

function currentPeriodEndOf(subscription: Stripe.Subscription): Date | null {
  const periodEnds = subscription.items.data.map((item) => item.current_period_end);
  return periodEnds.length > 0 ? new Date(Math.min(...periodEnds) * 1000) : null;
}

// The grace period starts at the first failure and is never extended by Stripe's retries.
function paymentFailureState(status: string, tracked: TrackedSubscription | null, observedAt: Date) {
  if (!OVERDUE_SUBSCRIPTION_STATUSES.has(status)) return { paymentFailedAt: null, gracePeriodEndsAt: null };
  const paymentFailedAt = tracked?.paymentFailedAt ?? observedAt;
  return { paymentFailedAt, gracePeriodEndsAt: tracked?.gracePeriodEndsAt ?? gracePeriodEndDateFrom(paymentFailedAt) };
}

async function applySubscriptionToPlan(userId: string, subscription: Stripe.Subscription): Promise<void> {
  if (ENDED_SUBSCRIPTION_STATUSES.has(subscription.status)) return removePlanFromUser(userId);
  if (!LIVE_SUBSCRIPTION_STATUSES.has(subscription.status) || (await keepsPlanUntilPaid(userId, subscription.status))) return invalidateForUser(userId);
  const planId = await findPlanIdForSubscription(subscription);
  if (planId) return assignPlanToUser(userId, planId);
  console.error(`[billing] Stripe subscription ${subscription.id} has no price mapped to a Watchlane plan`);
  await invalidateForUser(userId);
}

// Stripe switches the price even when the upgrade's payment fails, so an overdue subscription never changes a paid plan.
async function keepsPlanUntilPaid(userId: string, status: string): Promise<boolean> {
  if (!OVERDUE_SUBSCRIPTION_STATUSES.has(status)) return false;
  const owner = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { currentPlanId: true, trialEndsAt: true } });
  return owner.currentPlanId !== null && owner.trialEndsAt === null;
}

async function findPlanIdForSubscription(subscription: Stripe.Subscription): Promise<string | null> {
  const priceId = subscription.items.data[0]?.price.id;
  const planSlug = priceId ? planSlugForStripePrice(priceId) : undefined;
  if (!planSlug) return null;
  const plan = await prisma.plan.findUnique({ where: { slug: planSlug }, select: { id: true } });
  return plan?.id ?? null;
}
