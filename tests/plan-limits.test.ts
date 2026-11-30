import { beforeEach, describe, expect, it } from "vitest";
import { assertMailboxAllowance, countWorkspaceMailboxes } from "../src/services/mailbox-allowance.service";
import { authenticatedAgent, connectMailbox, createFolder, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";

beforeEach(resetCustomerData);

async function connectNumberedMailboxes(teamId: string, count: number): Promise<void> {
  for (let index = 1; index <= count; index += 1) {
    await assertMailboxAllowance(teamId, "MICROSOFT", `mailbox${index}@company.test`);
    await connectMailbox(teamId, `mailbox${index}@company.test`);
  }
}

function createWorkspaceAs(user: { id: string; email: string }, name: string) {
  return authenticatedAgent(user).post("/api/workspaces").send({ name });
}

describe("workspace limits", () => {
  it("Starter can create one workspace", async () => {
    const starter = await createUserOnPlan("starter");
    expect((await createWorkspaceAs(starter, "First")).status).toBe(201);
  });

  it("Starter cannot create a second workspace", async () => {
    const starter = await createUserOnPlan("starter");
    await createWorkspaceAs(starter, "First");
    const second = await createWorkspaceAs(starter, "Second");
    expect(second.status).toBe(403);
    expect(second.body).toMatchObject({ feature: "workspace_limit", limit: 1 });
  });

  it("Pro can create three workspaces but not a fourth", async () => {
    const pro = await createUserOnPlan("pro");
    for (const name of ["One", "Two", "Three"]) expect((await createWorkspaceAs(pro, name)).status).toBe(201);
    const fourth = await createWorkspaceAs(pro, "Four");
    expect(fourth.status).toBe(403);
    expect(fourth.body).toMatchObject({ feature: "workspace_limit", limit: 3 });
  });

  it("Pro+ can create multiple workspaces", async () => {
    const proPlus = await createUserOnPlan("pro_plus");
    for (const name of ["One", "Two", "Three"]) expect((await createWorkspaceAs(proPlus, name)).status).toBe(201);
  });
});

describe("mailbox limits", () => {
  it("Starter can connect one mailbox", async () => {
    const { teamId } = await createWorkspaceWithTeam((await createUserOnPlan("starter")).id);
    await expect(connectNumberedMailboxes(teamId, 1)).resolves.toBeUndefined();
  });

  it("Starter cannot connect a second mailbox", async () => {
    const { teamId } = await createWorkspaceWithTeam((await createUserOnPlan("starter")).id);
    await connectNumberedMailboxes(teamId, 1);
    await expect(assertMailboxAllowance(teamId, "MICROSOFT", "second@company.test")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("Pro can connect up to five mailboxes", async () => {
    const { teamId } = await createWorkspaceWithTeam((await createUserOnPlan("pro")).id);
    await expect(connectNumberedMailboxes(teamId, 5)).resolves.toBeUndefined();
  });

  it("Pro cannot connect a sixth mailbox", async () => {
    const { teamId } = await createWorkspaceWithTeam((await createUserOnPlan("pro")).id);
    await connectNumberedMailboxes(teamId, 5);
    await expect(assertMailboxAllowance(teamId, "MICROSOFT", "sixth@company.test")).rejects.toMatchObject({ body: { feature: "mailbox_limit", limit: 5 } });
  });

  it("Pro+ can connect unlimited mailboxes", async () => {
    const { teamId } = await createWorkspaceWithTeam((await createUserOnPlan("pro_plus")).id);
    await expect(connectNumberedMailboxes(teamId, 12)).resolves.toBeUndefined();
  });

  it("a shared mailbox connected to two teams counts as one mailbox", async () => {
    const pro = await createUserOnPlan("pro");
    const { workspaceId, teamId } = await createWorkspaceWithTeam(pro.id);
    const secondTeam = await authenticatedAgent(pro).post("/api/teams").send({ name: "Support" });
    await connectMailbox(teamId, "shared@company.test");
    await expect(assertMailboxAllowance(secondTeam.body.id, "MICROSOFT", "shared@company.test")).resolves.toBeUndefined();
    await connectMailbox(secondTeam.body.id, "shared@company.test");
    expect(await countWorkspaceMailboxes(workspaceId)).toBe(1);
  });

  it("reconnecting an already connected mailbox does not consume an allowance", async () => {
    const { teamId } = await createWorkspaceWithTeam((await createUserOnPlan("starter")).id);
    await connectNumberedMailboxes(teamId, 1);
    await expect(assertMailboxAllowance(teamId, "MICROSOFT", "mailbox1@company.test")).resolves.toBeUndefined();
  });

  it("folders do not consume mailbox allowances", async () => {
    const { workspaceId, teamId } = await createWorkspaceWithTeam((await createUserOnPlan("starter")).id);
    const mailbox = await connectMailbox(teamId, "only@company.test");
    for (const name of ["Inbox", "Billing", "Escalations"]) await createFolder(teamId, mailbox.id, name);
    expect(await countWorkspaceMailboxes(workspaceId)).toBe(1);
  });
});
