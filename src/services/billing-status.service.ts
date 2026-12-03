import { prisma } from "../lib/prisma";
import { OVERDUE_SUBSCRIPTION_STATUSES } from "../config/billing";
import { getEntitlementsByUser } from "./entitlements.service";

const BILLING_STATUS_SELECT = {
  trialEndsAt: true,
  stripeCustomerId: true,
  subscription: { select: { status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true, paymentFailedAt: true, gracePeriodEndsAt: true } },
} as const;

/** The signed-in user's own billing state, for the billing page and payment banners. */
export async function getBillingStatus(userId: string) {
  const [account, entitlements] = await Promise.all([prisma.user.findUniqueOrThrow({ where: { id: userId }, select: BILLING_STATUS_SELECT }), getEntitlementsByUser(userId)]);
  const paymentOverdue = account.subscription !== null && OVERDUE_SUBSCRIPTION_STATUSES.has(account.subscription.status);
  const accessPermitted = entitlements.plan !== null;
  return { plan: entitlements.plan, trialEndsAt: account.trialEndsAt, subscription: account.subscription, hasBillingAccount: account.stripeCustomerId !== null, accessPermitted, billingActionRequired: !accessPermitted || paymentOverdue };
}
