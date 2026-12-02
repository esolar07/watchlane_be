import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { syncSlaRecordsForThread } from "../src/services/sla-record.service";
import { sweepSlaRecords } from "../src/services/sla-record-sweep.service";
import { removeMailbox } from "../src/services/mailbox-removal.service";
import { connectMailbox, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";
import { addMessages, createThreadWithMessages, inbound, minutesAfter, outbound, recordsForThread, setTeamSlaMinutes } from "./reporting-helpers";

beforeEach(resetCustomerData);

const RECEIVED = new Date("2026-11-02T09:00:00Z");
const SLA_MINUTES = 60;

async function mailboxWithSla() {
  const owner = await createUserOnPlan("pro");
  const { teamId } = await createWorkspaceWithTeam(owner.id);
  await setTeamSlaMinutes(teamId, SLA_MINUTES);
  const mailbox = await connectMailbox(teamId, "support@company.test");
  return { ownerId: owner.id, teamId, mailboxId: mailbox.id };
}

describe("historical SLA records", () => {
  it("records a MET cycle with the team, mailbox and SLA target used", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED), outbound(minutesAfter(RECEIVED, 45))]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 50));
    const [record] = await recordsForThread(thread.id);
    expect(record).toMatchObject({ teamId, emailAccountId: mailboxId, status: "MET", slaMinutes: 60, deadlineAt: minutesAfter(RECEIVED, 60), firstResponseAt: minutesAfter(RECEIVED, 45), reconstructed: false });
  });

  it("records a reply after the deadline as BREACHED with the completed breach duration", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED), outbound(minutesAfter(RECEIVED, 90))]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 30));
    const [record] = await recordsForThread(thread.id);
    expect(record).toMatchObject({ status: "BREACHED", breachedAt: minutesAfter(RECEIVED, 60), breachDurationSeconds: 1800 });
  });

  it("marks an unanswered cycle BREACHED once the deadline passes, and keeps it BREACHED after a late reply", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED)]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 10));
    expect((await recordsForThread(thread.id))[0].status).toBe("PENDING");
    await sweepSlaRecords(minutesAfter(RECEIVED, 61));
    expect((await recordsForThread(thread.id))[0]).toMatchObject({ status: "BREACHED", breachDurationSeconds: null, resolvedAt: null });
    await addMessages(thread.id, teamId, [outbound(minutesAfter(RECEIVED, 120))]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 125));
    expect((await recordsForThread(thread.id))[0]).toMatchObject({ status: "BREACHED", firstResponseAt: minutesAfter(RECEIVED, 120), breachDurationSeconds: 3600 });
  });

  it("opens a second cycle when a conversation is reopened", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED), outbound(minutesAfter(RECEIVED, 30))]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 31));
    await addMessages(thread.id, teamId, [inbound(minutesAfter(RECEIVED, 300)), outbound(minutesAfter(RECEIVED, 400))]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 401));
    const records = await recordsForThread(thread.id);
    expect(records.map((record) => record.status)).toEqual(["MET", "BREACHED"]);
  });

  it("is idempotent when the same thread is synchronized repeatedly", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED), outbound(minutesAfter(RECEIVED, 30)), inbound(minutesAfter(RECEIVED, 40))]);
    for (let run = 0; run < 3; run += 1) await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 45));
    await Promise.all([syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 45)), syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 45))]);
    expect(await prisma.slaRecord.count({ where: { threadId: thread.id } })).toBe(2);
  });

  it("keeps the SLA target captured at the time when team settings change later", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED)]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 5));
    await setTeamSlaMinutes(teamId, 600);
    await addMessages(thread.id, teamId, [outbound(minutesAfter(RECEIVED, 120))]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 121));
    expect((await recordsForThread(thread.id))[0]).toMatchObject({ slaMinutes: 60, status: "BREACHED" });
  });

  it("leaves a cycle without a response timestamp open and unresolved", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED), inbound(minutesAfter(RECEIVED, 20))]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 30));
    expect(await recordsForThread(thread.id)).toMatchObject([{ status: "PENDING", firstResponseAt: null, resolvedAt: null, breachDurationSeconds: null }]);
  });

  it("ignores untracked (junk/deleted folder) messages", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED, false)]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 5));
    expect(await recordsForThread(thread.id)).toHaveLength(0);
  });

  it("flags cycles first recorded after their deadline as reconstructed", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED), outbound(minutesAfter(RECEIVED, 30))]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 24 * 60));
    expect((await recordsForThread(thread.id))[0]).toMatchObject({ status: "MET", reconstructed: true });
  });

  it("excludes a cycle whose conversation was dismissed before its deadline", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED)]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 5));
    await prisma.thread.update({ where: { id: thread.id }, data: { dismissedAt: minutesAfter(RECEIVED, 10) } });
    await sweepSlaRecords(minutesAfter(RECEIVED, 120));
    expect((await recordsForThread(thread.id))[0]).toMatchObject({ status: "EXCLUDED", resolvedAt: minutesAfter(RECEIVED, 10) });
  });

  it("closes an ongoing breach at dismissal time when dismissed after the deadline", async () => {
    const { teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED)]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 5));
    await sweepSlaRecords(minutesAfter(RECEIVED, 70));
    await prisma.thread.update({ where: { id: thread.id }, data: { dismissedAt: minutesAfter(RECEIVED, 90) } });
    await sweepSlaRecords(minutesAfter(RECEIVED, 120));
    expect((await recordsForThread(thread.id))[0]).toMatchObject({ status: "BREACHED", resolvedAt: minutesAfter(RECEIVED, 90), breachDurationSeconds: 1800 });
  });

  it("deletes SLA records together with the mailbox when the mailbox is removed", async () => {
    const { ownerId, teamId, mailboxId } = await mailboxWithSla();
    const thread = await createThreadWithMessages(teamId, mailboxId, [inbound(RECEIVED)]);
    await syncSlaRecordsForThread(thread.id, minutesAfter(RECEIVED, 5));
    await removeMailbox(ownerId, mailboxId);
    expect(await prisma.slaRecord.count()).toBe(0);
  });
});
