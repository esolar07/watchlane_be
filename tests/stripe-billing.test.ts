import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import Stripe from "stripe";
import { app } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { MILLISECONDS_PER_DAY } from "../src/lib/time";
import { syncAllMailboxes } from "../src/jobs/sync-mailboxes";
import { syncSlaRecordsForThread } from "../src/services/sla-record.service";
import { sweepSlaRecords } from "../src/services/sla-record-sweep.service";
import { authenticatedAgent, connectMailbox, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";
import { createThreadWithMessages, inbound, minutesAfter, recordsForThread, setTeamSlaMinutes } from "./reporting-helpers";

const WEBHOOK_SECRET = "whsec_watchlane_test";
const signer = new Stripe("sk_test_signing_only").webhooks;

const fakeStripe = vi.hoisted(() => ({
  subscriptionsById: new Map<string, unknown>(),
  customers: { create: vi.fn() },
  checkout: { sessions: { create: vi.fn() } },
  billingPortal: { sessions: { create: vi.fn() } },
  subscriptions: { retrieve: vi.fn(), list: vi.fn() },
}));

const syncedMailboxIds = vi.hoisted(() => [] as string[]);

vi.mock("../src/lib/stripe", async () => {
  const { default: StripeSdk } = await import("stripe");
  return {
    getStripeClient: () => ({ ...fakeStripe, webhooks: new StripeSdk("sk_test_verify_only").webhooks }),
    getStripeWebhookSecret: () => "whsec_watchlane_test",
  };
});

vi.mock("../src/services/microsoft-mail.service", () => ({ syncMailbox: vi.fn(async (id: string) => { syncedMailboxIds.push(id); }) }));

beforeEach(async () => {
  await resetCustomerData();
  vi.clearAllMocks();
  fakeStripe.subscriptionsById.clear();
  syncedMailboxIds.length = 0;
  fakeStripe.customers.create.mockImplementation(async (params: { metadata: { watchlaneUserId: string } }) => ({ id: `cus_${params.metadata.watchlaneUserId.slice(0, 8)}` }));
  fakeStripe.checkout.sessions.create.mockResolvedValue({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" });
  fakeStripe.billingPortal.sessions.create.mockResolvedValue({ url: "https://billing.stripe.com/p/session/test" });
  fakeStripe.subscriptions.retrieve.mockImplementation(async (id: string) => fakeStripe.subscriptionsById.get(id));
  fakeStripe.subscriptions.list.mockImplementation(async ({ customer }: { customer: string }) => ({ data: ([...fakeStripe.subscriptionsById.values()] as SubscriptionState[]).filter((subscription) => subscription.customer === customer && subscription.status !== "canceled") }));
});

interface SubscriptionState { id: string; customer: string; status: string; priceId?: string; cancelAtPeriodEnd?: boolean; userId?: string }

function putSubscription(state: SubscriptionState) {
  const periodEnd = Math.floor(Date.now() / 1000) + 30 * 86400;
  const subscription = {
    id: state.id, object: "subscription", customer: state.customer, status: state.status,
    cancel_at_period_end: state.cancelAtPeriodEnd ?? false, cancel_at: null, metadata: state.userId ? { watchlaneUserId: state.userId } : {},
    items: { data: [{ price: { id: state.priceId ?? "price_test_pro" }, current_period_end: periodEnd }] },
  };
  fakeStripe.subscriptionsById.set(state.id, subscription);
  return subscription;
}

let eventSequence = 0;

function sendWebhook(type: string, object: Record<string, unknown>, options: { eventId?: string; createdAt?: Date } = {}) {
  eventSequence += 1;
  const created = Math.floor((options.createdAt ?? new Date()).getTime() / 1000);
  const payload = JSON.stringify({ id: options.eventId ?? `evt_${eventSequence}`, object: "event", type, created, data: { object } });
  const signature = signer.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return request(app).post("/api/billing/webhook").set("Content-Type", "application/json").set("Stripe-Signature", signature).send(payload);
}

function invoiceFor(subscriptionId: string) {
  return { id: `in_${subscriptionId}`, object: "invoice", parent: { type: "subscription_details", subscription_details: { subscription: subscriptionId } } };
}

async function customerOnTrial() {
  const user = await createUserOnPlan("starter");
  await prisma.user.update({ where: { id: user.id }, data: { trialEndsAt: new Date(Date.now() + MILLISECONDS_PER_DAY), stripeCustomerId: `cus_${user.id.slice(0, 8)}` } });
  const workspace = await createWorkspaceWithTeam(user.id);
  return { user, ...workspace, customerId: `cus_${user.id.slice(0, 8)}` };
}

async function subscribedCustomer(status = "active") {
  const customer = await customerOnTrial();
  putSubscription({ id: `sub_${customer.user.id.slice(0, 8)}`, customer: customer.customerId, status, priceId: "price_test_pro" });
  await sendWebhook("customer.subscription.created", { id: `sub_${customer.user.id.slice(0, 8)}` });
  return { ...customer, subscriptionId: `sub_${customer.user.id.slice(0, 8)}` };
}

describe("POST /api/billing/checkout", () => {
  it("creates a hosted Checkout Session for the plan's server-side price and returns its URL", async () => {
    const user = await createUserOnPlan(null);
    const response = await authenticatedAgent(user).post("/api/billing/checkout").send({ planSlug: "pro" });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    expect(fakeStripe.checkout.sessions.create).toHaveBeenCalledWith(expect.objectContaining({
      mode: "subscription", ui_mode: "hosted_page", line_items: [{ price: "price_test_pro", quantity: 1 }],
      client_reference_id: user.id, customer: `cus_${user.id.slice(0, 8)}`, subscription_data: { metadata: { watchlaneUserId: user.id } },
      billing_address_collection: "auto", payment_method_collection: "always", allow_promotion_codes: false,
      submit_type: "auto", integration_identifier: "hosted_web_0001", origin_context: "web",
    }));
  });

  it("creates one Stripe customer per user and reuses it", async () => {
    const user = await createUserOnPlan(null);
    await authenticatedAgent(user).post("/api/billing/checkout").send({ planSlug: "starter" });
    await authenticatedAgent(user).post("/api/billing/checkout").send({ planSlug: "pro_plus" });
    expect(fakeStripe.customers.create).toHaveBeenCalledTimes(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).stripeCustomerId).toBe(`cus_${user.id.slice(0, 8)}`);
  });

  it("refuses Enterprise and unknown plans, and ignores any price sent by the browser", async () => {
    const agent = authenticatedAgent(await createUserOnPlan(null));
    expect((await agent.post("/api/billing/checkout").send({ planSlug: "enterprise" })).status).toBe(400);
    expect((await agent.post("/api/billing/checkout").send({ planSlug: "gold" })).status).toBe(404);
    await agent.post("/api/billing/checkout").send({ planSlug: "starter", priceId: "price_attacker" });
    expect(fakeStripe.checkout.sessions.create.mock.calls[0][0].line_items).toEqual([{ price: "price_test_starter", quantity: 1 }]);
  });

  it("refuses a second subscription while one is live", async () => {
    const { user } = await subscribedCustomer();
    const response = await authenticatedAgent(user).post("/api/billing/checkout").send({ planSlug: "pro_plus" });
    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: "ALREADY_SUBSCRIBED" });
  });

  it("refuses a second subscription and activates the first when its webhook never arrived", async () => {
    const { user, customerId } = await customerOnTrial();
    putSubscription({ id: "sub_missed", customer: customerId, status: "active", priceId: "price_test_pro" });
    const response = await authenticatedAgent(user).post("/api/billing/checkout").send({ planSlug: "pro" });
    expect([response.status, response.body.code]).toEqual([409, "ALREADY_SUBSCRIBED"]);
    expect(fakeStripe.checkout.sessions.create).not.toHaveBeenCalled();
    expect((await authenticatedAgent(user).get("/api/entitlements")).body).toMatchObject({ plan: { slug: "pro" } });
  });

  it("allows a new purchase when the cancellation webhook never arrived", async () => {
    const { user, subscriptionId, customerId } = await subscribedCustomer();
    putSubscription({ id: subscriptionId, customer: customerId, status: "canceled" });
    expect((await authenticatedAgent(user).post("/api/billing/checkout").send({ planSlug: "pro" })).status).toBe(200);
  });

  it("requires authentication", async () => {
    expect((await request(app).post("/api/billing/checkout").send({ planSlug: "pro" })).status).toBe(401);
  });
});

describe("POST /api/billing/portal", () => {
  it("opens the Customer Portal for the user's Stripe customer", async () => {
    const { user, customerId } = await customerOnTrial();
    const response = await authenticatedAgent(user).post("/api/billing/portal");
    expect(response.body).toEqual({ url: "https://billing.stripe.com/p/session/test" });
    expect(fakeStripe.billingPortal.sessions.create).toHaveBeenCalledWith(expect.objectContaining({ customer: customerId }));
  });

  it("returns 404 when the user has never started a subscription", async () => {
    expect((await authenticatedAgent(await createUserOnPlan(null)).post("/api/billing/portal")).status).toBe(404);
  });
});

describe("Stripe webhook", () => {
  it("rejects requests without a valid signature", async () => {
    const payload = JSON.stringify({ id: "evt_forged", type: "customer.subscription.updated", data: { object: { id: "sub_x" } } });
    const response = await request(app).post("/api/billing/webhook").set("Content-Type", "application/json").set("Stripe-Signature", "t=1,v1=bad").send(payload);
    expect(response.status).toBe(400);
    expect(fakeStripe.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("activates the purchased plan after checkout completes and ends the trial", async () => {
    const { user, customerId } = await customerOnTrial();
    putSubscription({ id: "sub_new", customer: customerId, status: "active", priceId: "price_test_pro_plus" });
    expect((await sendWebhook("checkout.session.completed", { id: "cs_1", object: "checkout.session", mode: "subscription", subscription: "sub_new" })).status).toBe(200);
    const owner = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: { currentPlan: true, subscription: true } });
    expect(owner).toMatchObject({ trialEndsAt: null, currentPlan: { slug: "pro_plus" }, subscription: { stripeSubscriptionId: "sub_new", status: "active" } });
    expect((await authenticatedAgent(user).get("/api/entitlements")).body).toMatchObject({ plan: { slug: "pro_plus" } });
  });

  it("finds the owner from subscription metadata when the customer was never linked", async () => {
    const user = await createUserOnPlan(null);
    putSubscription({ id: "sub_meta", customer: "cus_unlinked", status: "active", priceId: "price_test_starter", userId: user.id });
    await sendWebhook("customer.subscription.created", { id: "sub_meta" });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: { currentPlan: true } })).toMatchObject({ stripeCustomerId: "cus_unlinked", currentPlan: { slug: "starter" } });
  });

  it("processes a redelivered event only once", async () => {
    const { customerId } = await customerOnTrial();
    putSubscription({ id: "sub_dup", customer: customerId, status: "active" });
    await sendWebhook("customer.subscription.updated", { id: "sub_dup" }, { eventId: "evt_same" });
    await sendWebhook("customer.subscription.updated", { id: "sub_dup" }, { eventId: "evt_same" });
    expect(fakeStripe.subscriptions.retrieve).toHaveBeenCalledTimes(1);
  });

  it("follows plan changes made in the Customer Portal", async () => {
    const { user, subscriptionId, customerId } = await subscribedCustomer();
    putSubscription({ id: subscriptionId, customer: customerId, status: "active", priceId: "price_test_starter" });
    await sendWebhook("customer.subscription.updated", { id: subscriptionId });
    expect((await authenticatedAgent(user).get("/api/entitlements")).body).toMatchObject({ plan: { slug: "starter" } });
  });

  it("ignores late events from a subscription the user already replaced", async () => {
    const { user, customerId } = await subscribedCustomer();
    putSubscription({ id: "sub_old", customer: customerId, status: "canceled" });
    await sendWebhook("customer.subscription.deleted", { id: "sub_old" });
    expect((await authenticatedAgent(user).get("/api/entitlements")).body).toMatchObject({ plan: { slug: "pro" } });
  });
});

describe("cancellation", () => {
  it("keeps access until the paid-through date when cancelled at period end", async () => {
    const { user, subscriptionId, customerId } = await subscribedCustomer();
    putSubscription({ id: subscriptionId, customer: customerId, status: "active", cancelAtPeriodEnd: true });
    await sendWebhook("customer.subscription.updated", { id: subscriptionId });
    expect((await authenticatedAgent(user).get("/api/billing/subscription")).body).toMatchObject({ accessPermitted: true, subscription: { cancelAtPeriodEnd: true, status: "active" } });
  });

  it("locks the workspace when the subscription ends, keeping its data", async () => {
    const { user, subscriptionId, customerId, teamId } = await subscribedCustomer();
    await connectMailbox(teamId, "kept@company.test");
    putSubscription({ id: subscriptionId, customer: customerId, status: "canceled" });
    await sendWebhook("customer.subscription.deleted", { id: subscriptionId });
    const response = await authenticatedAgent(user).get(`/api/email-accounts?teamId=${teamId}`);
    expect(response.status).toBe(402);
    expect(response.body).toMatchObject({ code: "SUBSCRIPTION_REQUIRED" });
    expect(await prisma.emailAccount.count({ where: { teamId } })).toBe(1);
  });
});

describe("failed payments", () => {
  async function failPayment(subscriptionId: string, customerId: string, failedAt: Date) {
    putSubscription({ id: subscriptionId, customer: customerId, status: "past_due" });
    await sendWebhook("invoice.payment_failed", invoiceFor(subscriptionId), { createdAt: failedAt });
  }

  it("keeps full access during the seven-day grace period and flags billing action", async () => {
    const { user, subscriptionId, customerId, teamId } = await subscribedCustomer();
    await failPayment(subscriptionId, customerId, new Date());
    expect((await authenticatedAgent(user).get(`/api/email-accounts?teamId=${teamId}`)).status).toBe(200);
    const status = (await authenticatedAgent(user).get("/api/billing/subscription")).body;
    expect(status).toMatchObject({ accessPermitted: true, billingActionRequired: true, subscription: { status: "past_due" } });
    expect(Math.round((new Date(status.subscription.gracePeriodEndsAt).getTime() - Date.now()) / MILLISECONDS_PER_DAY)).toBe(7);
  });

  it("keeps the current plan when an upgrade's payment fails, then upgrades once it is paid", async () => {
    const { user, subscriptionId, customerId } = await subscribedCustomer();
    putSubscription({ id: subscriptionId, customer: customerId, status: "past_due", priceId: "price_test_pro_plus" });
    await sendWebhook("customer.subscription.updated", { id: subscriptionId });
    expect((await authenticatedAgent(user).get("/api/entitlements")).body).toMatchObject({ plan: { slug: "pro" } });
    putSubscription({ id: subscriptionId, customer: customerId, status: "active", priceId: "price_test_pro_plus" });
    await sendWebhook("invoice.paid", invoiceFor(subscriptionId));
    expect((await authenticatedAgent(user).get("/api/entitlements")).body).toMatchObject({ plan: { slug: "pro_plus" } });
  });

  it("does not restart the grace period on Stripe's retries", async () => {
    const { user, subscriptionId, customerId } = await subscribedCustomer();
    const firstFailure = new Date(Date.now() - 3 * MILLISECONDS_PER_DAY);
    await failPayment(subscriptionId, customerId, firstFailure);
    await failPayment(subscriptionId, customerId, new Date());
    const subscription = await prisma.subscription.findUniqueOrThrow({ where: { userId: user.id } });
    expect(subscription.paymentFailedAt?.getTime()).toBe(Math.floor(firstFailure.getTime() / 1000) * 1000);
    expect(subscription.gracePeriodEndsAt?.getTime()).toBe(subscription.paymentFailedAt!.getTime() + 7 * MILLISECONDS_PER_DAY);
  });

  it("locks workspace APIs after the grace period but keeps account and billing available", async () => {
    const { user, subscriptionId, customerId, teamId } = await subscribedCustomer();
    await failPayment(subscriptionId, customerId, new Date(Date.now() - 8 * MILLISECONDS_PER_DAY));
    const agent = authenticatedAgent(user);
    const locked = await agent.get(`/api/email-accounts?teamId=${teamId}`);
    expect(locked.status).toBe(402);
    expect(locked.body).toMatchObject({ code: "PAYMENT_OVERDUE" });
    for (const path of ["/api/me", "/api/entitlements", "/api/billing/subscription", "/api/workspaces", "/api/plans"]) expect((await agent.get(path)).status).toBe(200);
    expect((await agent.post("/api/billing/portal")).status).toBe(200);
  });

  it("restores access and clears the failure once the invoice is paid", async () => {
    const { user, subscriptionId, customerId, teamId } = await subscribedCustomer();
    await failPayment(subscriptionId, customerId, new Date(Date.now() - 8 * MILLISECONDS_PER_DAY));
    putSubscription({ id: subscriptionId, customer: customerId, status: "active" });
    await sendWebhook("invoice.paid", invoiceFor(subscriptionId));
    expect((await authenticatedAgent(user).get(`/api/email-accounts?teamId=${teamId}`)).status).toBe(200);
    expect(await prisma.subscription.findUniqueOrThrow({ where: { userId: user.id } })).toMatchObject({ paymentFailedAt: null, gracePeriodEndsAt: null });
  });
});

describe("workspace lock coverage", () => {
  async function lockedWorkspace() {
    const owner = await createUserOnPlan(null);
    return { owner, ...(await createWorkspaceWithTeam(owner.id)) };
  }

  it("blocks every workspace feature area", async () => {
    const { owner, teamId } = await lockedWorkspace();
    const agent = authenticatedAgent(owner);
    const protectedRequests = [
      agent.get("/api/dashboard/summary"), agent.get("/api/dashboard/team"), agent.get("/api/dashboard/aggregate?startDate=2026-11-01&endDate=2026-11-30"),
      agent.get(`/api/rules?teamId=${teamId}`), agent.get(`/api/teams/${teamId}`), agent.get(`/api/teams/${teamId}/members`),
      agent.get(`/api/teams/${teamId}/mailbox-invites`), agent.get("/api/workspaces/current/members"), agent.patch("/api/workspaces/current").send({ name: "x" }),
      agent.get("/api/reports/mailboxes"), agent.get("/api/reports/settings"),
    ];
    for (const response of await Promise.all(protectedRequests)) expect([response.status, response.body.code]).toEqual([402, "SUBSCRIPTION_REQUIRED"]);
  });

  it("does not affect a member's access to a different, paid workspace", async () => {
    const { owner: lockedOwner } = await lockedWorkspace();
    const paidOwner = await createUserOnPlan("pro");
    const paid = await createWorkspaceWithTeam(paidOwner.id);
    await prisma.teamMember.create({ data: { userId: lockedOwner.id, teamId: paid.teamId } });
    const response = await authenticatedAgent(lockedOwner).get(`/api/teams/${paid.teamId}`);
    expect(response.status).toBe(200);
  });
});

describe("background processing", () => {
  it("does not sync mailboxes of suspended workspaces", async () => {
    const paid = await createWorkspaceWithTeam((await createUserOnPlan("pro")).id);
    const suspended = await createWorkspaceWithTeam((await createUserOnPlan(null)).id);
    const paidMailbox = await connectMailbox(paid.teamId, "paid@company.test");
    await connectMailbox(suspended.teamId, "suspended@company.test");
    await syncAllMailboxes();
    expect(syncedMailboxIds).toEqual([paidMailbox.id]);
  });

  it("pauses SLA breach processing while suspended and catches up after reactivation", async () => {
    const { user, subscriptionId, customerId, teamId } = await subscribedCustomer();
    await setTeamSlaMinutes(teamId, 60);
    const mailbox = await connectMailbox(teamId, "support@company.test");
    const received = new Date(Date.now() - 3 * 60 * 60 * 1000);
    const thread = await createThreadWithMessages(teamId, mailbox.id, [inbound(received)]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(received, 30));
    putSubscription({ id: subscriptionId, customer: customerId, status: "canceled" });
    await sendWebhook("customer.subscription.deleted", { id: subscriptionId });
    await sweepSlaRecords();
    expect((await recordsForThread(thread.id))[0].status).toBe("PENDING");
    putSubscription({ id: "sub_resubscribed", customer: customerId, status: "active" });
    await sendWebhook("checkout.session.completed", { id: "cs_again", object: "checkout.session", mode: "subscription", subscription: "sub_resubscribed" });
    expect((await prisma.subscription.findUniqueOrThrow({ where: { userId: user.id } })).stripeSubscriptionId).toBe("sub_resubscribed");
    await sweepSlaRecords();
    expect((await recordsForThread(thread.id))[0].status).toBe("BREACHED");
  });
});
