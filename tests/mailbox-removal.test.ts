import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { authenticatedAgent, connectMailbox, createFolder, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";

beforeEach(resetCustomerData);

async function createThreadWithHistory(teamId: string, emailAccountId: string) {
  const thread = await prisma.thread.create({ data: { teamId, emailAccountId, externalThreadId: "external-thread", lastMessageAt: new Date() } });
  await prisma.message.create({ data: { teamId, threadId: thread.id, externalId: "external-message", direction: "INBOUND", sender: "customer@example.test", recipients: [], body: "Hello", sentAt: new Date() } });
  await prisma.evaluation.create({ data: { teamId, threadId: thread.id, type: "SLA_BREACH", result: "breached" } });
  await prisma.alert.create({ data: { teamId, threadId: thread.id, severity: "HIGH", title: "SLA breached", description: "No reply" } });
}

async function addTeamMember(teamId: string, role: "ADMIN" | "MEMBER") {
  const member = await createUserOnPlan("pro");
  await prisma.teamMember.create({ data: { userId: member.id, teamId, role } });
  return member;
}

describe("removing a mailbox", () => {
  it("owner removes the mailbox with its threads, messages, evaluations, alerts and folders", async () => {
    const owner = await createUserOnPlan("pro");
    const { teamId } = await createWorkspaceWithTeam(owner.id);
    const mailbox = await connectMailbox(teamId, "support@company.test");
    await createFolder(teamId, mailbox.id, "Inbox");
    await createThreadWithHistory(teamId, mailbox.id);
    expect((await authenticatedAgent(owner).delete(`/api/email-accounts/${mailbox.id}`)).status).toBe(204);
    const remaining = await Promise.all([prisma.emailAccount.count(), prisma.thread.count(), prisma.message.count(), prisma.evaluation.count(), prisma.alert.count(), prisma.emailFolder.count()]);
    expect(remaining).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("returns 404 for a mailbox in another team", async () => {
    const owner = await createUserOnPlan("pro");
    await createWorkspaceWithTeam(owner.id);
    const { teamId: otherTeamId } = await createWorkspaceWithTeam((await createUserOnPlan("pro")).id);
    const foreignMailbox = await connectMailbox(otherTeamId, "other@company.test");
    expect((await authenticatedAgent(owner).delete(`/api/email-accounts/${foreignMailbox.id}`)).status).toBe(404);
  });

  it("a member cannot remove a mailbox someone else connected", async () => {
    const { teamId } = await createWorkspaceWithTeam((await createUserOnPlan("pro")).id);
    const member = await addTeamMember(teamId, "MEMBER");
    const mailbox = await connectMailbox(teamId, "support@company.test");
    expect((await authenticatedAgent(member).delete(`/api/email-accounts/${mailbox.id}`)).status).toBe(403);
    expect(await prisma.emailAccount.count()).toBe(1);
  });

  it("a user in several teams removes a mailbox without selecting a team, using their role in the mailbox's team", async () => {
    const owner = await createUserOnPlan("pro");
    await createWorkspaceWithTeam(owner.id);
    const { teamId: otherTeamId } = await createWorkspaceWithTeam((await createUserOnPlan("pro")).id);
    await prisma.teamMember.create({ data: { userId: owner.id, teamId: otherTeamId, role: "ADMIN" } });
    const mailbox = await connectMailbox(otherTeamId, "support@other.test");
    expect((await authenticatedAgent(owner).delete(`/api/email-accounts/${mailbox.id}`)).status).toBe(204);
  });

  it("a user in several teams cannot remove another's mailbox in a team where they are only a member", async () => {
    const owner = await createUserOnPlan("pro");
    await createWorkspaceWithTeam(owner.id);
    const { teamId: otherTeamId } = await createWorkspaceWithTeam((await createUserOnPlan("pro")).id);
    await prisma.teamMember.create({ data: { userId: owner.id, teamId: otherTeamId, role: "MEMBER" } });
    const mailbox = await connectMailbox(otherTeamId, "support@other.test");
    expect((await authenticatedAgent(owner).delete(`/api/email-accounts/${mailbox.id}`)).status).toBe(403);
  });

  it("a member can remove a mailbox they connected", async () => {
    const { teamId } = await createWorkspaceWithTeam((await createUserOnPlan("pro")).id);
    const member = await addTeamMember(teamId, "MEMBER");
    const mailbox = await prisma.emailAccount.update({ where: { id: (await connectMailbox(teamId, "me@company.test")).id }, data: { userId: member.id } });
    expect((await authenticatedAgent(member).delete(`/api/email-accounts/${mailbox.id}`)).status).toBe(204);
  });
});
