import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app";
import { connectMailbox, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";

const syncedMailboxIds = vi.hoisted(() => [] as string[]);
const runWeeklyReportCycle = vi.hoisted(() => vi.fn(async () => {}));

vi.mock("../src/services/microsoft-mail.service", () => ({ syncMailbox: vi.fn(async (id: string) => { syncedMailboxIds.push(id); }) }));
vi.mock("../src/jobs/weekly-reports", () => ({ runWeeklyReportCycle }));

beforeEach(async () => {
  await resetCustomerData();
  vi.clearAllMocks();
  syncedMailboxIds.length = 0;
});

function callAsScheduler(path: string, secret = "cron-secret-for-tests") {
  return request(app).get(path).set("Authorization", `Bearer ${secret}`);
}

describe("scheduled jobs", () => {
  it("syncs mailboxes when the scheduler calls", async () => {
    const { teamId } = await createWorkspaceWithTeam((await createUserOnPlan("pro")).id);
    const mailbox = await connectMailbox(teamId, "support@company.test");
    expect((await callAsScheduler("/api/cron/sync-mailboxes")).status).toBe(200);
    expect(syncedMailboxIds).toEqual([mailbox.id]);
  });

  it("runs the weekly report cycle when the scheduler calls", async () => {
    expect((await callAsScheduler("/api/cron/weekly-reports")).status).toBe(200);
    expect(runWeeklyReportCycle).toHaveBeenCalledTimes(1);
  });

  it.each(["/api/cron/sync-mailboxes", "/api/cron/weekly-reports"])("refuses callers without the secret: %s", async (path) => {
    expect((await request(app).get(path)).status).toBe(401);
    expect((await callAsScheduler(path, "wrong")).status).toBe(401);
    expect(runWeeklyReportCycle).not.toHaveBeenCalled();
  });
});
