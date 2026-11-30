import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { invalidateAll } from "../src/services/entitlements.service";
import { findOrCreateAccount, findOrCreatePlaceholderUser } from "../src/services/user.service";
import { MILLISECONDS_PER_DAY } from "../src/lib/time";
import { authenticatedAgent, connectMailbox, createUserOnPlan, resetCustomerData } from "./helpers";

beforeEach(resetCustomerData);

let accountSequence = 0;

async function signUpNewAccount() {
  accountSequence += 1;
  return findOrCreateAccount(`signup${accountSequence}@company.test`, "New Customer");
}

async function expireTrial(userId: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { trialEndsAt: new Date(Date.now() - 1000) } });
  invalidateAll();
}

async function firstTeamIdOf(userId: string): Promise<string> {
  const membership = await prisma.teamMember.findFirstOrThrow({ where: { userId }, select: { teamId: true } });
  return membership.teamId;
}

describe("free trial at account creation", () => {
  it("gives every new account 7 days of Starter", async () => {
    const account = await signUpNewAccount();
    const me = await authenticatedAgent(account).get("/api/me");
    expect(me.body).toMatchObject({ currentPlan: { slug: "starter" }, trialExpired: false });
    expect(Math.round((new Date(me.body.trialEndsAt).getTime() - Date.now()) / MILLISECONDS_PER_DAY)).toBe(7);
  });

  it("unlocks Starter entitlements on the auto-created workspace", async () => {
    const account = await signUpNewAccount();
    const entitlements = await authenticatedAgent(account).get("/api/entitlements");
    expect(entitlements.body).toMatchObject({ plan: { slug: "starter" }, features: { mailbox_limit: 1, history_days: 30, weekly_reports: false } });
  });

  it("does not restart the trial on later sign-ins", async () => {
    const account = await signUpNewAccount();
    await expireTrial(account.id);
    await findOrCreateAccount(account.email);
    const me = await authenticatedAgent(account).get("/api/me");
    expect(me.body).toMatchObject({ currentPlan: null, trialExpired: true });
  });

  it("starts for an invited member on their first sign-in", async () => {
    const invited = await findOrCreatePlaceholderUser("invited@company.test");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: invited.id } })).trialEndsAt).toBeNull();
    await findOrCreateAccount("invited@company.test");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: invited.id } })).trialEndsAt).not.toBeNull();
  });

  it("is not given to users who already have a paid plan", async () => {
    const paying = await createUserOnPlan("pro");
    await findOrCreateAccount(paying.email);
    const me = await authenticatedAgent(paying).get("/api/me");
    expect(me.body).toMatchObject({ currentPlan: { slug: "pro" }, trialEndsAt: null });
  });
});

describe("after the trial ends", () => {
  it("prompts the user to upgrade and keeps their data", async () => {
    const account = await signUpNewAccount();
    await connectMailbox(await firstTeamIdOf(account.id), "kept@company.test");
    await expireTrial(account.id);
    const blocked = await authenticatedAgent(account).post("/api/teams").send({ name: "Second" });
    expect(blocked.status).toBe(402);
    expect(blocked.body).toMatchObject({ code: "TRIAL_EXPIRED" });
    expect((await authenticatedAgent(account).get("/api/entitlements")).body).toMatchObject({ plan: null, usage: { mailboxes_used: 1 } });
  });

  it("users who never had a trial get the generic billing message", async () => {
    const response = await authenticatedAgent(await createUserOnPlan(null)).post("/api/workspaces").send({ name: "Any" });
    expect(response.body).toMatchObject({ code: "SUBSCRIPTION_REQUIRED" });
  });

  it("upgrading ends the trial so it never expires", async () => {
    const account = await signUpNewAccount();
    const admin = authenticatedAgent(await prisma.user.create({ data: { email: "admin@watchlane.test" } }));
    await admin.put(`/api/admin/users/${account.id}/plan`).send({ slug: "pro" });
    const me = await authenticatedAgent(account).get("/api/me");
    expect(me.body).toMatchObject({ currentPlan: { slug: "pro" }, trialEndsAt: null, trialExpired: false });
  });
});
