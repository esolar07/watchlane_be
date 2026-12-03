// One-time Stripe setup for the current STRIPE_SECRET_KEY (test or live mode).
// Creates the monthly prices from the Plan catalog, optionally registers the webhook endpoint,
// and writes the resulting ids and signing secret into .env. Safe to re-run: existing prices/endpoints are reused.
//   npm run stripe:setup                                  # prices only
//   npm run stripe:setup -- https://api.example.com       # prices + webhook at <url>/api/billing/webhook
import fs from "node:fs";
import Stripe from "stripe";
import { prisma } from "../lib/prisma";

const ENV_FILE = ".env";
const SELF_SERVICE_PLANS = [
  { slug: "starter", envKey: "STRIPE_PRICE_STARTER" },
  { slug: "pro", envKey: "STRIPE_PRICE_PRO" },
  { slug: "pro_plus", envKey: "STRIPE_PRICE_PRO_PLUS" },
];
const WEBHOOK_EVENTS: Stripe.WebhookEndpointCreateParams.EnabledEvent[] = [
  "checkout.session.completed", "customer.subscription.created", "customer.subscription.updated",
  "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed",
];

function requireSecretKey(): string {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!/^sk_(test|live)_/.test(key)) throw new Error("Put a real Stripe secret key (sk_test_… or sk_live_…) in STRIPE_SECRET_KEY first.");
  return key;
}

function writeEnvValue(key: string, value: string): void {
  const current = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, "utf8") : "";
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^${key}=.*$`, "m");
  const next = pattern.test(current) ? current.replace(pattern, line) : `${current.replace(/\n?$/, "\n")}${line}\n`;
  fs.writeFileSync(ENV_FILE, next);
}

async function findOrCreateMonthlyPrice(stripe: Stripe, slug: string): Promise<string> {
  const lookupKey = `watchlane_${slug}_monthly`;
  const existing = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  if (existing.data[0]) return existing.data[0].id;
  const plan = await prisma.plan.findUniqueOrThrow({ where: { slug }, select: { name: true, monthlyPriceCents: true } });
  if (plan.monthlyPriceCents === null) throw new Error(`Plan ${slug} has no monthly price`);
  const price = await stripe.prices.create({ currency: "usd", unit_amount: plan.monthlyPriceCents, recurring: { interval: "month" }, lookup_key: lookupKey, product_data: { name: `Watchlane ${plan.name}` } });
  return price.id;
}

async function registerWebhook(stripe: Stripe, apiBaseUrl: string): Promise<void> {
  const url = `${apiBaseUrl.replace(/\/$/, "")}/api/billing/webhook`;
  const endpoints = await stripe.webhookEndpoints.list({ limit: 100 });
  if (endpoints.data.some((endpoint) => endpoint.url === url)) return console.log(`Webhook already registered at ${url} (signing secret unchanged)`);
  const endpoint = await stripe.webhookEndpoints.create({ url, enabled_events: WEBHOOK_EVENTS, description: "Watchlane billing" });
  writeEnvValue("STRIPE_WEBHOOK_SECRET", endpoint.secret!);
  console.log(`Webhook registered at ${url}; signing secret saved to ${ENV_FILE}`);
}

async function setupStripe(apiBaseUrl: string | undefined): Promise<void> {
  const stripe = new Stripe(requireSecretKey());
  for (const plan of SELF_SERVICE_PLANS) {
    const priceId = await findOrCreateMonthlyPrice(stripe, plan.slug);
    writeEnvValue(plan.envKey, priceId);
    console.log(`${plan.envKey}=${priceId}`);
  }
  if (apiBaseUrl) await registerWebhook(stripe, apiBaseUrl);
}

if (require.main === module) {
  setupStripe(process.argv[2])
    .then(() => process.exit(0))
    .catch((err) => { console.error("Stripe setup failed:", err instanceof Error ? err.message : err); process.exit(1); });
}
