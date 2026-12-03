import type Stripe from "stripe";
import { prisma } from "../lib/prisma";
import { getStripeClient, getStripeWebhookSecret } from "../lib/stripe";
import { isUniqueViolation } from "../lib/prisma-errors";
import { InvalidWebhookSignatureError } from "../lib/errors";
import { stripeReferenceId, syncStripeSubscription } from "./stripe-subscription-sync.service";

const SUBSCRIPTION_LIFECYCLE_EVENTS = new Set<string>(["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"]);
const INVOICE_OUTCOME_EVENTS = new Set<string>(["invoice.paid", "invoice.payment_failed"]);

export function verifyStripeEvent(rawBody: Buffer, signature: string | undefined): Stripe.Event {
  const stripe = getStripeClient();
  const webhookSecret = getStripeWebhookSecret();
  if (!signature || !Buffer.isBuffer(rawBody)) throw new InvalidWebhookSignatureError();
  try { return stripe.webhooks.constructEvent(rawBody, signature, webhookSecret); } catch { throw new InvalidWebhookSignatureError(); }
}

/** Applies one verified Stripe event. Each event id is processed once; a failure releases it for Stripe's retry. */
export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  const subscriptionId = subscriptionIdFromEvent(event);
  if (!subscriptionId || !(await claimStripeEvent(event))) return;
  try { await syncStripeSubscription(subscriptionId, new Date(event.created * 1000)); } catch (error) {
    await prisma.stripeWebhookEvent.delete({ where: { id: event.id } });
    throw error;
  }
}

function subscriptionIdFromEvent(event: Stripe.Event): string | null {
  if (event.type === "checkout.session.completed") return stripeReferenceId(event.data.object.subscription);
  if (SUBSCRIPTION_LIFECYCLE_EVENTS.has(event.type)) return (event.data.object as Stripe.Subscription).id;
  if (!INVOICE_OUTCOME_EVENTS.has(event.type)) return null;
  return stripeReferenceId((event.data.object as Stripe.Invoice).parent?.subscription_details?.subscription ?? null);
}

async function claimStripeEvent(event: Stripe.Event): Promise<boolean> {
  try { await prisma.stripeWebhookEvent.create({ data: { id: event.id, type: event.type } }); return true; } catch (error) {
    if (isUniqueViolation(error)) return false;
    throw error;
  }
}
