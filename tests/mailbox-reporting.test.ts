import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { syncSlaRecordsForThread } from "../src/services/sla-record.service";
import { authenticatedAgent, connectMailbox, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";
import { createThreadWithMessages, DAY_MS, inbound, MessageSpec, minutesAfter, outbound, setTeamSlaMinutes } from "./reporting-helpers";

beforeEach(resetCustomerData);

const THREE_DAYS_AGO = () => new Date(Date.now() - 3 * DAY_MS);

async function recordConversation(teamId: string, mailboxId: string, messages: MessageSpec[]) {
  const thread = await createThreadWithMessages(teamId, mailboxId, messages);
  await syncSlaRecordsForThread(thread.id);
  return thread;
}

async function workspaceWithTwoMailboxes(planSlug: string | null = "pro") {
  const owner = await createUserOnPlan(planSlug);
  const { workspaceId, teamId } = await createWorkspaceWithTeam(owner.id);
  await setTeamSlaMinutes(teamId, 60);
  const sales = await connectMailbox(teamId, "sales@company.test");
  const support = await connectMailbox(teamId, "support@company.test");
  return { owner, workspaceId, teamId, sales, support };
}

async function seedKnownOutcomes(teamId: string, salesId: string, supportId: string) {
  const received = THREE_DAYS_AGO();
  await recordConversation(teamId, salesId, [inbound(received), outbound(minutesAfter(received, 30))]);
  await recordConversation(teamId, salesId, [inbound(received), outbound(minutesAfter(received, 90))]);
  await recordConversation(teamId, supportId, [inbound(received), outbound(minutesAfter(received, 10)), inbound(minutesAfter(received, 100)), outbound(minutesAfter(received, 120))]);
  await recordConversation(teamId, supportId, [inbound(new Date(Date.now() - 10 * 60_000))]);
}

function mailboxEntry(body: { mailboxes: { mailbox: { id: string } }[] }, mailboxId: string) {
  return body.mailboxes.find((entry) => entry.mailbox.id === mailboxId) as Record<string, any>;
}

describe("GET /api/reports/mailboxes", () => {
  it("aggregates historical SLA metrics per mailbox", async () => {
    const { owner, teamId, sales, support } = await workspaceWithTwoMailboxes();
    await seedKnownOutcomes(teamId, sales.id, support.id);
    const response = await authenticatedAgent(owner).get("/api/reports/mailboxes?period=7d");
    expect(response.status).toBe(200);
    expect(mailboxEntry(response.body, sales.id).metrics).toMatchObject({ conversationsReceived: 2, conversationsResponded: 2, metCycles: 1, breachedCycles: 1, slaCompliancePercent: 50, averageFirstResponseSeconds: 3600, breachedConversations: 1, averageBreachDurationSeconds: 1800 });
    expect(mailboxEntry(response.body, support.id).metrics).toMatchObject({ conversationsReceived: 2, conversationsResponded: 1, metCycles: 2, pendingCycles: 1, slaCompliancePercent: 100, averageFirstResponseSeconds: 900, breachedConversations: 0, averageBreachDurationSeconds: null });
  });

  it("counts each conversation once in workspace totals even when it has several SLA cycles", async () => {
    const { owner, teamId, sales, support } = await workspaceWithTwoMailboxes();
    await seedKnownOutcomes(teamId, sales.id, support.id);
    const response = await authenticatedAgent(owner).get("/api/reports/mailboxes?period=7d");
    expect(response.body.totals).toMatchObject({ conversationsReceived: 4, conversationsResponded: 3, metCycles: 3, breachedCycles: 1, pendingCycles: 1, slaCompliancePercent: 75 });
  });

  it("filters by explicit start and end dates", async () => {
    const { owner, teamId, sales } = await workspaceWithTwoMailboxes();
    const old = new Date(Date.now() - 20 * DAY_MS);
    await recordConversation(teamId, sales.id, [inbound(old), outbound(minutesAfter(old, 5))]);
    await recordConversation(teamId, sales.id, [inbound(THREE_DAYS_AGO()), outbound(minutesAfter(THREE_DAYS_AGO(), 5))]);
    const range = `startDate=${new Date(Date.now() - 7 * DAY_MS).toISOString()}&endDate=${new Date().toISOString()}`;
    const response = await authenticatedAgent(owner).get(`/api/reports/mailboxes?${range}`);
    expect(response.body.totals.conversationsReceived).toBe(1);
  });

  it("filters by mailbox type", async () => {
    const { owner, sales } = await workspaceWithTwoMailboxes();
    await prisma.emailAccount.update({ where: { id: sales.id }, data: { userId: owner.id } });
    const response = await authenticatedAgent(owner).get("/api/reports/mailboxes?mailboxType=personal");
    expect(response.body.mailboxes.map((entry: { mailbox: { id: string } }) => entry.mailbox.id)).toEqual([sales.id]);
  });

  it("reports live open and at-risk conversations from operational data", async () => {
    const { owner, teamId, sales } = await workspaceWithTwoMailboxes();
    const waitingSince = new Date(Date.now() - 55 * 60_000);
    await prisma.thread.create({ data: { teamId, emailAccountId: sales.id, externalThreadId: "open-1", coverageStatus: "UNCOVERED", lastInboundAt: waitingSince, lastMessageAt: waitingSince } });
    const response = await authenticatedAgent(owner).get("/api/reports/mailboxes");
    expect(mailboxEntry(response.body, sales.id).live).toEqual({ openConversations: 1, atRiskConversations: 1, overdueConversations: 0 });
  });

  it("clamps the requested window to the plan's retention without deleting older data", async () => {
    const { owner, teamId, sales } = await workspaceWithTwoMailboxes("starter");
    const fortyFiveDaysAgo = new Date(Date.now() - 45 * DAY_MS);
    await recordConversation(teamId, sales.id, [inbound(fortyFiveDaysAgo), outbound(minutesAfter(fortyFiveDaysAgo, 5))]);
    const response = await authenticatedAgent(owner).get("/api/reports/mailboxes?period=90d");
    expect(response.body.retention.clampedByRetention).toBe(true);
    expect(response.body.totals.conversationsReceived).toBe(0);
    expect(await prisma.slaRecord.count()).toBe(1);
  });

  it("requires an active paid plan", async () => {
    const { owner } = await workspaceWithTwoMailboxes(null);
    const response = await authenticatedAgent(owner).get("/api/reports/mailboxes");
    expect(response.status).toBe(402);
  });

  it("rejects invalid query parameters", async () => {
    const { owner } = await workspaceWithTwoMailboxes();
    expect((await authenticatedAgent(owner).get("/api/reports/mailboxes?period=1y")).status).toBe(400);
    expect((await authenticatedAgent(owner).get("/api/reports/mailboxes?startDate=2026-11-10&endDate=2026-11-01")).status).toBe(400);
    expect((await authenticatedAgent(owner).get("/api/reports/mailboxes?mailboxType=robot")).status).toBe(400);
  });
});

describe("GET /api/reports/mailboxes/:mailboxId", () => {
  it("returns trends and a previous-period comparison on full reporting plans", async () => {
    const { owner, teamId, sales } = await workspaceWithTwoMailboxes();
    const lastWeek = new Date(Date.now() - 10 * DAY_MS);
    await recordConversation(teamId, sales.id, [inbound(lastWeek), outbound(minutesAfter(lastWeek, 120))]);
    await recordConversation(teamId, sales.id, [inbound(THREE_DAYS_AGO()), outbound(minutesAfter(THREE_DAYS_AGO(), 10))]);
    const response = await authenticatedAgent(owner).get(`/api/reports/mailboxes/${sales.id}?period=7d`);
    expect(response.body).toMatchObject({ reportingLevel: "full", mailbox: { id: sales.id, emailAddress: "sales@company.test" }, metrics: { conversationsReceived: 1, slaCompliancePercent: 100 } });
    expect(response.body.comparison).toMatchObject({ metrics: { conversationsReceived: 1, slaCompliancePercent: 0 }, change: { slaCompliancePercent: 100, conversationsReceived: 0, averageFirstResponseSeconds: -6600 } });
    expect(response.body.trends).toHaveLength(1);
  });

  it("returns basic reporting without trends or comparison on Starter", async () => {
    const { owner, sales } = await workspaceWithTwoMailboxes("starter");
    const response = await authenticatedAgent(owner).get(`/api/reports/mailboxes/${sales.id}`);
    expect(response.body).toMatchObject({ reportingLevel: "basic", trends: null, comparison: null });
  });

  it("returns 404 for a mailbox in another workspace", async () => {
    const { owner } = await workspaceWithTwoMailboxes();
    const foreign = await workspaceWithTwoMailboxes();
    const response = await authenticatedAgent(owner).get(`/api/reports/mailboxes/${foreign.sales.id}`);
    expect(response.status).toBe(404);
  });
});

describe("reporting access control", () => {
  async function workspaceWithMemberInOneTeam() {
    const setup = await workspaceWithTwoMailboxes();
    const otherTeam = await prisma.team.create({ data: { name: "Billing", workspaceId: setup.workspaceId } });
    const billing = await connectMailbox(otherTeam.id, "billing@company.test");
    const member = await createUserOnPlan(null);
    await prisma.teamMember.create({ data: { userId: member.id, teamId: setup.teamId, role: "MEMBER" } });
    return { ...setup, billing, member };
  }

  it("shows a MEMBER only the mailboxes of their own teams", async () => {
    const { member, sales, support } = await workspaceWithMemberInOneTeam();
    const response = await authenticatedAgent(member).get("/api/reports/mailboxes");
    expect(response.status).toBe(200);
    expect(response.body.mailboxes.map((entry: { mailbox: { id: string } }) => entry.mailbox.id).sort()).toEqual([sales.id, support.id].sort());
  });

  it("hides mailboxes of other teams from a MEMBER", async () => {
    const { member, billing } = await workspaceWithMemberInOneTeam();
    expect((await authenticatedAgent(member).get(`/api/reports/mailboxes/${billing.id}`)).status).toBe(404);
  });

  it("shows a workspace ADMIN every mailbox in the workspace", async () => {
    const { workspaceId, billing } = await workspaceWithMemberInOneTeam();
    const admin = await createUserOnPlan(null);
    await prisma.workspaceMember.create({ data: { userId: admin.id, workspaceId, role: "ADMIN" } });
    expect((await authenticatedAgent(admin).get(`/api/reports/mailboxes/${billing.id}`)).status).toBe(200);
  });

  it("refuses a workspace the user cannot access", async () => {
    const { owner } = await workspaceWithTwoMailboxes();
    const foreign = await workspaceWithTwoMailboxes();
    const response = await authenticatedAgent(owner).get("/api/reports/mailboxes").set("X-Workspace-Id", foreign.workspaceId);
    expect(response.status).toBe(403);
  });
});

describe("folder-level mailbox reporting", () => {
  async function mailboxWithFolders(planSlug = "pro") {
    const setup = await workspaceWithTwoMailboxes(planSlug);
    const billingFolder = await prisma.emailFolder.create({ data: { teamId: setup.teamId, emailAccountId: setup.sales.id, externalId: "billing", name: "Billing", path: "Inbox/Billing", monitored: true } });
    const ordersFolder = await prisma.emailFolder.create({ data: { teamId: setup.teamId, emailAccountId: setup.sales.id, externalId: "orders", name: "Orders", path: "Inbox/Orders", monitored: true } });
    for (const [folderId, replyMinutes] of [[billingFolder.id, 10], [billingFolder.id, 90], [ordersFolder.id, 5]] as const) {
      const thread = await recordConversation(setup.teamId, setup.sales.id, [inbound(THREE_DAYS_AGO()), outbound(minutesAfter(THREE_DAYS_AGO(), replyMinutes))]);
      await prisma.thread.update({ where: { id: thread.id }, data: { folderIds: [folderId] } });
    }
    return { ...setup, billingFolder, ordersFolder };
  }

  it("filters mailbox metrics to one folder", async () => {
    const { owner, sales, billingFolder } = await mailboxWithFolders();
    const response = await authenticatedAgent(owner).get(`/api/reports/mailboxes/${sales.id}?period=7d&folderId=${billingFolder.id}`);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ folder: { id: billingFolder.id, path: "Inbox/Billing" }, metrics: { conversationsReceived: 2, slaCompliancePercent: 50 }, folders: null });
  });

  it("breaks mailbox metrics down by monitored folder", async () => {
    const { owner, sales } = await mailboxWithFolders();
    const response = await authenticatedAgent(owner).get(`/api/reports/mailboxes/${sales.id}?period=7d`);
    const byName = Object.fromEntries(response.body.folders.map((entry: any) => [entry.folder.name, entry.metrics.conversationsReceived]));
    expect(byName).toEqual({ Billing: 2, Orders: 1 });
  });

  it("omits the folder breakdown and rejects folder filters without folder monitoring", async () => {
    const { owner, sales, billingFolder } = await mailboxWithFolders("starter");
    expect((await authenticatedAgent(owner).get(`/api/reports/mailboxes/${sales.id}`)).body.folders).toBeNull();
    const response = await authenticatedAgent(owner).get(`/api/reports/mailboxes/${sales.id}?folderId=${billingFolder.id}`);
    expect(response.status).toBe(403);
    expect(response.body.feature).toBe("folder_monitoring");
  });

  it("returns 404 for a folder that belongs to another mailbox", async () => {
    const { owner, support, billingFolder } = await mailboxWithFolders();
    expect((await authenticatedAgent(owner).get(`/api/reports/mailboxes/${support.id}?folderId=${billingFolder.id}`)).status).toBe(404);
  });
});
