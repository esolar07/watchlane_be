import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/services/email.service", async (importOriginal) => ({ ...(await importOriginal<object>()), sendEmail: vi.fn() }));

const { sendEmail } = await import("../src/services/email.service");
const { prisma } = await import("../src/lib/prisma");
const { invalidateAll } = await import("../src/services/entitlements.service");
const { syncSlaRecordsForThread } = await import("../src/services/sla-record.service");
const { generateDueWeeklyReports } = await import("../src/services/weekly-report-generation.service");
const { MAX_DELIVERY_ATTEMPTS, processDueDeliveries } = await import("../src/services/report-delivery.service");
const { EmailDeliveryError } = await import("../src/lib/email-delivery-error");
const { authenticatedAgent, connectMailbox, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } = await import("./helpers");
const { createThreadWithMessages, inbound, minutesAfter, outbound, setTeamSlaMinutes } = await import("./reporting-helpers");

const sendEmailMock = vi.mocked(sendEmail);
const MONDAY_9AM_NEW_YORK = new Date("2026-11-09T14:00:00Z");
const MONDAY_7AM_NEW_YORK = new Date("2026-11-09T12:00:00Z");
const TUESDAY_IN_REPORTED_WEEK = new Date("2026-11-03T15:00:00Z");
const TUESDAY_IN_PREVIOUS_WEEK = new Date("2026-10-27T15:00:00Z");
const MINUTES = (count: number) => new Date(MONDAY_9AM_NEW_YORK.getTime() + count * 60_000);

beforeEach(async () => {
  await resetCustomerData();
  sendEmailMock.mockReset();
  sendEmailMock.mockResolvedValue({ id: "provider-message-id", provider: "resend" });
});

async function workspaceWithWeeklyReports() {
  const owner = await createUserOnPlan("pro");
  const { workspaceId, teamId } = await createWorkspaceWithTeam(owner.id);
  await prisma.workspace.update({ where: { id: workspaceId }, data: { name: "Acme Support" } });
  await setTeamSlaMinutes(teamId, 60);
  const sales = await connectMailbox(teamId, "sales@company.test");
  const support = await connectMailbox(teamId, "support@company.test");
  const admin = await createUserOnPlan(null);
  await prisma.workspaceMember.create({ data: { userId: admin.id, workspaceId, role: "ADMIN" } });
  return { owner, admin, workspaceId, teamId, sales, support };
}

async function enableReports(owner: { id: string; email: string }) {
  const response = await authenticatedAgent(owner).put("/api/reports/settings").send({ enabled: true, timezone: "America/New_York", dayOfWeek: 1, deliveryTime: "08:00" });
  expect(response.status).toBe(200);
}

async function recordConversation(teamId: string, mailboxId: string, receivedAt: Date, replyMinutes: number) {
  const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(receivedAt), outbound(minutesAfter(receivedAt, replyMinutes))]);
  await syncSlaRecordsForThread(thread.id, MONDAY_9AM_NEW_YORK);
}

async function seedTwoWeeks(teamId: string, salesId: string, supportId: string) {
  await recordConversation(teamId, salesId, TUESDAY_IN_REPORTED_WEEK, 30);
  await recordConversation(teamId, salesId, TUESDAY_IN_REPORTED_WEEK, 90);
  await recordConversation(teamId, supportId, TUESDAY_IN_REPORTED_WEEK, 10);
  await recordConversation(teamId, salesId, TUESDAY_IN_PREVIOUS_WEEK, 20);
  await recordConversation(teamId, supportId, TUESDAY_IN_PREVIOUS_WEEK, 120);
}

async function generatedSetup() {
  const setup = await workspaceWithWeeklyReports();
  await enableReports(setup.owner);
  await seedTwoWeeks(setup.teamId, setup.sales.id, setup.support.id);
  await generateDueWeeklyReports(MONDAY_9AM_NEW_YORK);
  return setup;
}

describe("weekly report generation", () => {
  it("generates exactly one consolidated report per workspace for the previous Monday–Sunday", async () => {
    await generatedSetup();
    const reports = await prisma.weeklyReport.findMany();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ reportType: "WORKSPACE_WEEKLY", periodStart: new Date("2026-11-02T05:00:00Z"), periodEnd: new Date("2026-11-09T05:00:00Z"), timezone: "America/New_York" });
  });

  it("stores workspace totals, a mailbox breakdown and week-over-week trends without double counting", async () => {
    await generatedSetup();
    const snapshot = (await prisma.weeklyReport.findFirstOrThrow()).metrics as Record<string, any>;
    expect(snapshot).toMatchObject({ workspace: { name: "Acme Support" }, period: { firstDay: "2026-11-02", lastDay: "2026-11-08" }, metrics: { conversationsReceived: 3, breachedConversations: 1, metCycles: 2, breachedCycles: 1 } });
    expect(snapshot.metrics.slaCompliancePercent).toBeCloseTo(66.67, 2);
    expect(snapshot.previousPeriod.metrics).toMatchObject({ conversationsReceived: 2, slaCompliancePercent: 50 });
    const byAddress = Object.fromEntries(snapshot.mailboxes.map((entry: any) => [entry.mailbox.emailAddress, entry]));
    expect(byAddress["sales@company.test"]).toMatchObject({ metrics: { slaCompliancePercent: 50 }, previousMetrics: { slaCompliancePercent: 100 }, trend: "declining" });
    expect(byAddress["support@company.test"]).toMatchObject({ metrics: { slaCompliancePercent: 100 }, previousMetrics: { slaCompliancePercent: 0 }, trend: "improving" });
  });

  it("defaults recipients to the workspace owner and admins", async () => {
    const { owner, admin } = await generatedSetup();
    const deliveries = await prisma.reportDelivery.findMany();
    expect(deliveries.map((delivery) => delivery.userId).sort()).toEqual([owner.id, admin.id].sort());
    expect(deliveries.every((delivery) => delivery.deliveryStatus === "PENDING")).toBe(true);
  });

  it("does not generate before the configured delivery time in the workspace time zone", async () => {
    const setup = await workspaceWithWeeklyReports();
    await enableReports(setup.owner);
    expect(await generateDueWeeklyReports(MONDAY_7AM_NEW_YORK)).toBe(0);
  });

  it("does not generate when weekly reports are disabled", async () => {
    const setup = await workspaceWithWeeklyReports();
    await authenticatedAgent(setup.owner).put("/api/reports/settings").send({ enabled: false });
    expect(await generateDueWeeklyReports(MONDAY_9AM_NEW_YORK)).toBe(0);
  });

  it("is idempotent across repeated and concurrent scheduler runs", async () => {
    await generatedSetup();
    expect(await generateDueWeeklyReports(MONDAY_9AM_NEW_YORK)).toBe(0);
    expect(await generateDueWeeklyReports(MINUTES(60 * 24))).toBe(0);
    await Promise.all([generateDueWeeklyReports(MINUTES(10)), generateDueWeeklyReports(MINUTES(10))]);
    expect(await prisma.weeklyReport.count()).toBe(1);
    expect(await prisma.reportDelivery.count()).toBe(2);
  });

  it("stops generating after the workspace is downgraded, keeping existing reports", async () => {
    const setup = await generatedSetup();
    const starter = await prisma.plan.findUniqueOrThrow({ where: { slug: "starter" } });
    await prisma.user.update({ where: { id: setup.owner.id }, data: { currentPlanId: starter.id } });
    invalidateAll();
    expect(await generateDueWeeklyReports(new Date("2026-11-16T14:00:00Z"))).toBe(0);
    expect(await prisma.weeklyReport.count()).toBe(1);
  });

  it("drops recipients who are no longer workspace admins", async () => {
    const setup = await workspaceWithWeeklyReports();
    await enableReports(setup.owner);
    await prisma.workspaceMember.deleteMany({ where: { userId: setup.admin.id } });
    await generateDueWeeklyReports(MONDAY_9AM_NEW_YORK);
    expect((await prisma.reportDelivery.findMany()).map((delivery) => delivery.userId)).toEqual([setup.owner.id]);
  });
});

describe("weekly report delivery", () => {
  it("sends one consolidated email per recipient exactly once", async () => {
    await generatedSetup();
    await Promise.all([processDueDeliveries(MINUTES(1)), processDueDeliveries(MINUTES(1))]);
    await processDueDeliveries(MINUTES(2));
    expect(sendEmailMock).toHaveBeenCalledTimes(2);
    expect(sendEmailMock.mock.calls.every(([message]) => message.subject === "Your Watchlane Weekly Report" && message.to.length === 1)).toBe(true);
    expect(sendEmailMock.mock.calls[0][0].idempotencyKey).toMatch(/^weekly-report-delivery:/);
    expect(sendEmailMock.mock.calls[0][0].from.address).toBe("reports@watchlane.test");
    expect(await prisma.weeklyReport.count({ where: { status: "DELIVERED" } })).toBe(1);
  });

  it("renders the workspace breakdown, attention notice and authenticated links", async () => {
    const { workspaceId } = await generatedSetup();
    await processDueDeliveries(MINUTES(1));
    const report = await prisma.weeklyReport.findFirstOrThrow({ where: { workspaceId } });
    const { html, text } = sendEmailMock.mock.calls[0][0];
    expect(html).toContain("Acme Support");
    expect(html).toContain("Nov 2 – Nov 8, 2026");
    expect(html).toContain("Sales Inbox");
    expect(html).toContain("Needs attention");
    expect(html).toContain("▼ Declining");
    expect(html).toContain(`/reports/weekly/${report.id}`);
    expect(html).toContain("/reports/settings");
    expect(text).toContain("SLA compliance: 66.67%");
  });

  it("retries transient provider failures with exponential backoff", async () => {
    await generatedSetup();
    sendEmailMock.mockRejectedValue(new EmailDeliveryError("rate limited", "rate_limit_exceeded", 429));
    await processDueDeliveries(MINUTES(1));
    const delivery = await prisma.reportDelivery.findFirstOrThrow();
    expect(delivery).toMatchObject({ deliveryStatus: "PENDING", attemptCount: 1, errorCode: "rate_limit_exceeded", nextAttemptAt: MINUTES(6) });
    sendEmailMock.mockResolvedValue({ id: "provider-message-id", provider: "resend" });
    expect(await processDueDeliveries(MINUTES(5))).toBe(0);
    await processDueDeliveries(MINUTES(6));
    expect(await prisma.reportDelivery.count({ where: { deliveryStatus: "SENT" } })).toBe(2);
  });

  it("gives up after the maximum number of attempts", async () => {
    await generatedSetup();
    sendEmailMock.mockRejectedValue(new EmailDeliveryError("provider down", "internal_server_error", 500));
    for (let minute = 1; minute <= 24 * 60; minute += 30) await processDueDeliveries(MINUTES(minute));
    const deliveries = await prisma.reportDelivery.findMany();
    expect(deliveries.every((delivery) => delivery.deliveryStatus === "FAILED" && delivery.attemptCount === MAX_DELIVERY_ATTEMPTS)).toBe(true);
  });

  it("fails permanent errors immediately, keeps the snapshot, and lets an admin requeue them", async () => {
    const { owner } = await generatedSetup();
    sendEmailMock.mockRejectedValue(new EmailDeliveryError("invalid recipient", "validation_error", 422));
    await processDueDeliveries(MINUTES(1));
    const report = await prisma.weeklyReport.findFirstOrThrow();
    expect(report.status).toBe("DELIVERY_FAILED");
    const response = await authenticatedAgent(owner).post(`/api/reports/weekly/${report.id}/deliveries/retry`);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ requeued: 2, report: { status: "GENERATED", deliverySummary: { pending: 2, failed: 0 } } });
  });
});
