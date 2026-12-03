import type { Request, Response } from "express";
import { createCheckoutSession, createCustomerPortalSession } from "../services/stripe-checkout.service";
import { handleStripeEvent, verifyStripeEvent } from "../services/stripe-webhook.service";
import { getBillingStatus } from "../services/billing-status.service";

interface CheckoutBody { planSlug?: unknown }

// The frontend calls these with fetch, so the Stripe URL is returned as JSON instead of a 303 redirect.
export async function startCheckout(req: Request<{}, {}, CheckoutBody>, res: Response) {
  const url = await createCheckoutSession(req.user!.userId, req.body?.planSlug);
  res.json({ url });
}

export async function openCustomerPortal(req: Request, res: Response) {
  const url = await createCustomerPortalSession(req.user!.userId);
  res.json({ url });
}

export async function getSubscription(req: Request, res: Response) {
  res.json(await getBillingStatus(req.user!.userId));
}

export async function receiveStripeWebhook(req: Request, res: Response) {
  const event = verifyStripeEvent(req.body, req.header("stripe-signature"));
  await handleStripeEvent(event);
  res.json({ received: true });
}
