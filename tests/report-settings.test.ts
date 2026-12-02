import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { syncSlaRecordsForThread } from "../src/services/sla-record.service";
import { generateDueWeeklyReports } from "../src/services/weekly-report-generation.service";
import { authenticatedAgent, connectMailbox, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";
import { createThreadWithMessages, DAY_MS, inbound, minutesAfter, outbound } from "./reporting-helpers";

beforeEach(resetCustomerData);

const MONDAY_AFTER_DELIVERY = new Date("2026-11-09T15:00:00Z");

async function workspaceSetup(planSlug = "pro") {
  const owner = await createUserOnPlan(planSlug);
  const { workspaceId, teamId } = await createWorkspaceWithTeam(owner.id);
  const sales = await connectMailbox(teamId, "sales@company.test");
  const teamMember = await createUserOnPlan(null);
  await prisma.teamMember.create({ data: { userId: teamMember.id, teamId, role: "MEMBER" } });
  const admin = await createUserOnPlan(null);
  await prisma.workspaceMember.create({ data: { userId: admin.id, workspaceId, role: "ADMIN" } });
  return { owner, admin, teamMember, workspaceId, teamId, sales };
}

describe("report settings", () => {
  it("returns defaults with owners and admins as default and eligible recipients", async () => {
    const { owner, admin } = await workspaceSetup();
    const response = await authenticatedAgent(owner).get("/api/reports/settings");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ weeklyReportsAvailable: true, enabled: false, dayOfWeek: 1, deliveryTime: "08:00", timezone: "America/New_York" });
    expect(response.body.recipients.map((recipient: { userId: string }) => recipient.userId)).toEqual([owner.id, admin.id]);
    expect(response.body.eligibleRecipients.map((recipient: { role: string }) => recipient.role)).toEqual(["OWNER", "ADMIN"]);
  });

  it("saves the schedule, recipients and workspace time zone", async () => {
    const { owner, workspaceId } = await workspaceSetup();
    const response = await authenticatedAgent(owner).put("/api/reports/settings").send({ enabled: true, recipientUserIds: [owner.id], timezone: "Europe/Madrid", dayOfWeek: 2, deliveryTime: "07:30" });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ enabled: true, dayOfWeek: 2, deliveryTime: "07:30", timezone: "Europe/Madrid", recipients: [{ userId: owner.id, email: owner.email }] });
    expect((await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId } })).timezone).toBe("Europe/Madrid");
  });

  it("stores the default recipients when reports are first enabled without a recipient list", async () => {
    const { owner, admin } = await workspaceSetup();
    await authenticatedAgent(owner).put("/api/reports/settings").send({ enabled: true });
    const recipients = await prisma.reportRecipient.findMany();
    expect(recipients.map((recipient) => recipient.userId).sort()).toEqual([owner.id, admin.id].sort());
  });

  it("keeps recipients unchanged when a later update omits them", async () => {
    const { owner } = await workspaceSetup();
    await authenticatedAgent(owner).put("/api/reports/settings").send({ enabled: true, recipientUserIds: [owner.id] });
    const response = await authenticatedAgent(owner).put("/api/reports/settings").send({ deliveryTime: "09:00" });
    expect(response.body.recipients).toEqual([{ userId: owner.id, email: owner.email }]);
  });

  it("keeps exactly one weekly report configuration per workspace", async () => {
    const { owner } = await workspaceSetup();
    for (const enabled of [true, false, true]) await authenticatedAgent(owner).put("/api/reports/settings").send({ enabled });
    expect(await prisma.reportSubscription.count()).toBe(1);
  });

  it("prevents Starter workspaces from enabling weekly emails", async () => {
    const { owner } = await workspaceSetup("starter");
    const response = await authenticatedAgent(owner).put("/api/reports/settings").send({ enabled: true });
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ feature: "weekly_reports", plan: "starter" });
  });

  it("still lets a downgraded workspace disable reports", async () => {
    const { owner } = await workspaceSetup("starter");
    expect((await authenticatedAgent(owner).put("/api/reports/settings").send({ enabled: false })).status).toBe(200);
  });

  it("forbids MEMBERs from reading or changing report settings", async () => {
    const { teamMember } = await workspaceSetup();
    expect((await authenticatedAgent(teamMember).get("/api/reports/settings")).status).toBe(403);
    expect((await authenticatedAgent(teamMember).put("/api/reports/settings").send({ enabled: false })).status).toBe(403);
  });

  it("lets a workspace ADMIN manage report settings", async () => {
    const { admin } = await workspaceSetup();
    expect((await authenticatedAgent(admin).put("/api/reports/settings").send({ enabled: true, recipientUserIds: [admin.id] })).status).toBe(200);
  });

  it("rejects recipients who are not workspace owners or admins", async () => {
    const { owner, teamMember } = await workspaceSetup();
    const outsider = await createUserOnPlan("pro");
    const response = await authenticatedAgent(owner).put("/api/reports/settings").send({ recipientUserIds: [teamMember.id, outsider.id] });
    expect(response.status).toBe(400);
    expect(response.body.unauthorizedUserIds).toEqual([teamMember.id, outsider.id]);
  });

  it("validates schedule fields", async () => {
    const { owner } = await workspaceSetup();
    const agent = authenticatedAgent(owner);
    for (const body of [{ timezone: "Mars/Olympus" }, { deliveryTime: "25:00" }, { dayOfWeek: 7 }, { enabled: "yes" }, { recipientUserIds: "everyone" }]) {
      expect((await agent.put("/api/reports/settings").send(body)).status).toBe(400);
    }
  });
});

describe("workspace weekly report API", () => {
  async function generatedReport() {
    const setup = await workspaceSetup();
    await authenticatedAgent(setup.owner).put("/api/reports/settings").send({ enabled: true });
    await generateDueWeeklyReports(MONDAY_AFTER_DELIVERY);
    return { ...setup, report: await prisma.weeklyReport.findFirstOrThrow() };
  }

  it("returns live workspace reporting for the last completed week by default", async () => {
    const { owner, teamId, sales } = await workspaceSetup();
    const lastWeek = new Date(Date.now() - 7 * DAY_MS);
    const thread = await createThreadWithMessages(teamId, sales.id, [inbound(lastWeek), outbound(minutesAfter(lastWeek, 5))]);
    await syncSlaRecordsForThread(thread.id);
    const response = await authenticatedAgent(owner).get("/api/reports/weekly");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ reportType: "WORKSPACE_WEEKLY", period: { timezone: "America/New_York" }, metrics: { conversationsReceived: 1 }, mailboxes: [{ mailbox: { id: sales.id }, trend: "insufficient_data" }] });
    expect(new Date(response.body.period.end).getTime() - new Date(response.body.period.start).getTime()).toBeGreaterThanOrEqual(167 * 3_600_000);
  });

  it("accepts an explicit period for live workspace reporting", async () => {
    const { owner } = await workspaceSetup();
    const response = await authenticatedAgent(owner).get("/api/reports/weekly?period=30d");
    expect(response.status).toBe(200);
    expect(response.body.retention.clampedByRetention).toBe(false);
  });

  it("lists generated snapshots and filters by status", async () => {
    const { owner, report } = await generatedReport();
    expect((await authenticatedAgent(owner).get("/api/reports/weekly/snapshots")).body.reports.map((entry: { id: string }) => entry.id)).toEqual([report.id]);
    expect((await authenticatedAgent(owner).get("/api/reports/weekly/snapshots?status=DELIVERED")).body.reports).toHaveLength(0);
    expect((await authenticatedAgent(owner).get("/api/reports/weekly/snapshots?status=SENT")).status).toBe(400);
  });

  it("returns the stored snapshot unchanged when opened later", async () => {
    const { owner, report, sales } = await generatedReport();
    await prisma.emailAccount.update({ where: { id: sales.id }, data: { emailAddress: "renamed@company.test" } });
    const response = await authenticatedAgent(owner).get(`/api/reports/weekly/${report.id}`);
    expect(response.status).toBe(200);
    expect(response.body.report.metrics.mailboxes[0].mailbox.emailAddress).toBe("sales@company.test");
  });

  it("forbids MEMBERs from workspace reports", async () => {
    const { teamMember, report } = await generatedReport();
    const agent = authenticatedAgent(teamMember);
    for (const path of ["/api/reports/weekly", "/api/reports/weekly/snapshots", `/api/reports/weekly/${report.id}`]) expect((await agent.get(path)).status).toBe(403);
    expect((await agent.post(`/api/reports/weekly/${report.id}/deliveries/retry`)).status).toBe(403);
  });

  it("returns 404 for a report that belongs to another workspace", async () => {
    const { report } = await generatedReport();
    const stranger = await workspaceSetup();
    expect((await authenticatedAgent(stranger.owner).get(`/api/reports/weekly/${report.id}`)).status).toBe(404);
  });

  it("hides snapshots older than the plan's retention window", async () => {
    const { owner, workspaceId } = await workspaceSetup("starter");
    const oldWeekStart = new Date(Date.now() - 60 * DAY_MS);
    await prisma.weeklyReport.create({ data: { workspaceId, periodStart: oldWeekStart, periodEnd: new Date(oldWeekStart.getTime() + 7 * DAY_MS), timezone: "UTC", generatedAt: new Date(), metrics: {}, idempotencyKey: "old-report" } });
    expect((await authenticatedAgent(owner).get("/api/reports/weekly/snapshots")).body.reports).toHaveLength(0);
  });
});
