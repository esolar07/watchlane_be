import Stripe from "stripe";
import { config } from "../config/env";
import { BillingNotConfiguredError } from "./errors";

let stripeClient: Stripe | null = null;

export function getStripeClient(): Stripe {
  if (!config.stripe.secretKey) throw new BillingNotConfiguredError();
  stripeClient ??= new Stripe(config.stripe.secretKey);
  return stripeClient;
}

export function getStripeWebhookSecret(): string {
  if (!config.stripe.webhookSecret) throw new BillingNotConfiguredError();
  return config.stripe.webhookSecret;
}
