import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../src/app";
import { prisma } from "../src/lib/prisma";
import { assertMailboxAllowance, countWorkspaceMailboxes } from "../src/services/mailbox-allowance.service";
import { authenticatedAgent, connectMailbox, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";

beforeEach(resetCustomerData);

describe("plan catalog", () => {
  it("lists only the paid plans plus Enterprise, with prices", async () => {
    const response = await request(app).get("/api/plans");
    const catalog = response.body.plans.map((plan: { slug: string; monthlyPriceCents: number | null }) => [plan.slug, plan.monthlyPriceCents]);
    expect(catalog).toEqual([["starter", 2400], ["pro", 5900], ["pro_plus", 19900], ["enterprise", null]]);
  });

  it("no longer offers a free plan", async () => {
    expect(await prisma.plan.findUnique({ where: { slug: "free" } })).toBeNull();
  });
});

describe("users without a paid plan", () => {
  it("cannot create a workspace", async () => {
    const response = await authenticatedAgent(await createUserOnPlan(null)).post("/api/workspaces").send({ name: "Sneaky" });
    expect(response.status).toBe(402);
    expect(response.body).toMatchObject({ code: "SUBSCRIPTION_REQUIRED" });
  });

  it("cannot connect a mailbox to an auto-created workspace", async () => {
    const { teamId } = await createWorkspaceWithTeam((await createUserOnPlan(null)).id);
    await expect(assertMailboxAllowance(teamId, "MICROSOFT", "box@company.test")).rejects.toMatchObject({ statusCode: 402 });
  });

  it("cannot create additional teams", async () => {
    const planless = await createUserOnPlan(null);
    await createWorkspaceWithTeam(planless.id);
    expect((await authenticatedAgent(planless).post("/api/teams").send({ name: "Extra" })).status).toBe(402);
  });

  it("see a billing-required entitlement state", async () => {
    const planless = await createUserOnPlan(null);
    await createWorkspaceWithTeam(planless.id);
    const response = await authenticatedAgent(planless).get("/api/entitlements");
    expect(response.body).toMatchObject({ plan: null, features: { mailbox_limit: 0, weekly_reports: false } });
  });
});

describe("legacy free accounts", () => {
  it("keep their data and previous limits but are hidden from the catalog", async () => {
    const legacy = await createUserOnPlan("legacy_free");
    const { teamId } = await createWorkspaceWithTeam(legacy.id);
    await connectMailbox(teamId, "kept@company.test");
    const response = await authenticatedAgent(legacy).get("/api/entitlements");
    expect(response.body).toMatchObject({ plan: { slug: "legacy_free" }, usage: { mailboxes_used: 1 } });
    await expect(assertMailboxAllowance(teamId, "MICROSOFT", "second@company.test")).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("isolation between customers", () => {
  it("a user cannot select another customer's workspace", async () => {
    const owner = await createUserOnPlan("pro");
    const { workspaceId } = await createWorkspaceWithTeam(owner.id);
    const outsider = await createUserOnPlan("pro");
    await createWorkspaceWithTeam(outsider.id);
    const response = await authenticatedAgent(outsider).get("/api/entitlements").set("x-workspace-id", workspaceId);
    expect(response.status).toBe(403);
  });

  it("mailbox usage is counted per workspace", async () => {
    const first = await createWorkspaceWithTeam((await createUserOnPlan("starter")).id);
    const second = await createWorkspaceWithTeam((await createUserOnPlan("starter")).id);
    await connectMailbox(first.teamId, "same@company.test");
    await expect(assertMailboxAllowance(second.teamId, "MICROSOFT", "other@company.test")).resolves.toBeUndefined();
    expect(await countWorkspaceMailboxes(second.workspaceId)).toBe(0);
  });

  it("a member's own plan does not raise the workspace owner's limits", async () => {
    const starterOwner = await createUserOnPlan("starter");
    const { teamId } = await createWorkspaceWithTeam(starterOwner.id);
    const proPlusMember = await createUserOnPlan("pro_plus");
    await prisma.teamMember.create({ data: { userId: proPlusMember.id, teamId } });
    await connectMailbox(teamId, "first@company.test");
    await expect(assertMailboxAllowance(teamId, "MICROSOFT", "second@company.test")).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("admin plan assignment", () => {
  async function adminAgent() {
    return authenticatedAgent(await prisma.user.create({ data: { email: "admin@watchlane.test" } }));
  }

  it("activates a plan-less user so they can create a workspace", async () => {
    const planless = await createUserOnPlan(null);
    const assigned = await (await adminAgent()).put(`/api/admin/users/${planless.id}/plan`).send({ slug: "pro" });
    expect(assigned.body).toMatchObject({ user: { currentPlan: { slug: "pro" } } });
    expect((await authenticatedAgent(planless).post("/api/workspaces").send({ name: "Activated" })).status).toBe(201);
  });

  it("refuses to assign the retired free plan", async () => {
    const planless = await createUserOnPlan(null);
    expect((await (await adminAgent()).put(`/api/admin/users/${planless.id}/plan`).send({ slug: "legacy_free" })).status).toBe(404);
  });

  it("is not available to non-admins", async () => {
    const planless = await createUserOnPlan(null);
    expect((await authenticatedAgent(planless).put(`/api/admin/users/${planless.id}/plan`).send({ slug: "pro_plus" })).status).toBe(403);
  });
});
