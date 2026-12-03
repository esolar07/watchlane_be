import type Stripe from "stripe";
import { prisma } from "../lib/prisma";
import { getStripeClient } from "../lib/stripe";
import { config } from "../config/env";
import { ENTERPRISE_PLAN_SLUG, LIVE_SUBSCRIPTION_STATUSES, stripePriceIdForPlan } from "../config/billing";
import { AlreadySubscribedError, BillingAccountNotFoundError, BillingNotConfiguredError, PlanNotFoundError, ValidationError } from "../lib/errors";
import { syncStripeSubscription } from "./stripe-subscription-sync.service";

// Stripe's generated hosted-Checkout configuration (checked against stripe@23 types, API 2026-11-18.endive).
const HOSTED_CHECKOUT_SETTINGS = {
  mode: "subscription",
  ui_mode: "hosted_page",
  billing_address_collection: "auto",
  payment_method_collection: "always",
  allow_promotion_codes: false,
  submit_type: "auto",
  integration_identifier: "hosted_web_0001",
  origin_context: "web",
} as const satisfies Stripe.Checkout.SessionCreateParams;

const BILLING_OWNER_SELECT = { id: true, email: true, name: true, stripeCustomerId: true } as const;

interface BillingOwnerAccount { id: string; email: string; name: string | null; stripeCustomerId: string | null }

/** Starts a monthly subscription purchase for the signed-in user and returns the Stripe-hosted Checkout URL. */
export async function createCheckoutSession(userId: string, planSlug: unknown): Promise<string> {
  const priceId = await resolveCheckoutPriceId(planSlug);
  const owner = await loadBillingOwnerAccount(userId);
  const customerId = await ensureStripeCustomer(owner);
  await assertNoLiveSubscription(customerId);
  const session = await getStripeClient().checkout.sessions.create(buildCheckoutParams(userId, customerId, priceId));
  if (!session.url) throw new Error(`Stripe Checkout Session ${session.id} has no URL`);
  return session.url;
}

/** Opens the Stripe Customer Portal (payment method, invoices, plan changes, cancellation). */
export async function createCustomerPortalSession(userId: string): Promise<string> {
  const owner = await loadBillingOwnerAccount(userId);
  if (!owner.stripeCustomerId) throw new BillingAccountNotFoundError();
  const session = await getStripeClient().billingPortal.sessions.create({ customer: owner.stripeCustomerId, return_url: `${config.frontendUrl}/billing` });
  return session.url;
}

async function resolveCheckoutPriceId(planSlug: unknown): Promise<string> {
  if (typeof planSlug !== "string" || !planSlug) throw new ValidationError("planSlug is required");
  if (planSlug === ENTERPRISE_PLAN_SLUG) throw new ValidationError("Enterprise is arranged with the Watchlane team. Contact sales to get started.");
  const plan = await prisma.plan.findUnique({ where: { slug: planSlug }, select: { isActive: true } });
  if (!plan?.isActive) throw new PlanNotFoundError(planSlug);
  const priceId = stripePriceIdForPlan(planSlug);
  if (!priceId) throw new BillingNotConfiguredError();
  return priceId;
}

function loadBillingOwnerAccount(userId: string): Promise<BillingOwnerAccount> {
  return prisma.user.findUniqueOrThrow({ where: { id: userId }, select: BILLING_OWNER_SELECT });
}

// Asks Stripe rather than the local mirror: a late or missed webhook must not allow a second purchase.
async function assertNoLiveSubscription(customerId: string): Promise<void> {
  const subscriptions = await getStripeClient().subscriptions.list({ customer: customerId, limit: 100 });
  const liveSubscription = subscriptions.data.find(({ status }) => LIVE_SUBSCRIPTION_STATUSES.has(status));
  if (!liveSubscription) return;
  await syncStripeSubscription(liveSubscription.id);
  throw new AlreadySubscribedError();
}

async function ensureStripeCustomer(owner: BillingOwnerAccount): Promise<string> {
  if (owner.stripeCustomerId) return owner.stripeCustomerId;
  const customer = await getStripeClient().customers.create(
    { email: owner.email, name: owner.name ?? undefined, metadata: { watchlaneUserId: owner.id } },
    { idempotencyKey: `watchlane-customer-${owner.id}` },
  );
  await prisma.user.updateMany({ where: { id: owner.id, stripeCustomerId: null }, data: { stripeCustomerId: customer.id } });
  return (await prisma.user.findUniqueOrThrow({ where: { id: owner.id }, select: { stripeCustomerId: true } })).stripeCustomerId!;
}

function buildCheckoutParams(userId: string, customerId: string, priceId: string): Stripe.Checkout.SessionCreateParams {
  const ownerReference = { watchlaneUserId: userId };
  return {
    ...HOSTED_CHECKOUT_SETTINGS,
    customer: customerId, client_reference_id: userId, line_items: [{ price: priceId, quantity: 1 }],
    metadata: ownerReference, subscription_data: { metadata: ownerReference },
    success_url: `${config.frontendUrl}/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${config.frontendUrl}/pricing?checkout=canceled`,
  };
}
