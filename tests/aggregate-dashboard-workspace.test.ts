import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { authenticatedAgent, connectMailbox, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";

beforeEach(resetCustomerData);

const DATE_RANGE = `startDate=${new Date(Date.now() - 7 * 86_400_000).toISOString()}&endDate=${new Date().toISOString()}`;
const TEN_HOURS_AGO = () => new Date(Date.now() - 10 * 3_600_000);
const AGGREGATE_PATH = `/api/dashboard/aggregate?${DATE_RANGE}`;

async function createWorkspaceWithOpenThreads(ownerUserId: string, openThreadCount: number) {
  const { workspaceId, teamId } = await createWorkspaceWithTeam(ownerUserId);
  const mailbox = await connectMailbox(teamId, `support-${workspaceId}@company.test`);
  for (let index = 0; index < openThreadCount; index += 1) {
    await prisma.thread.create({ data: { teamId, emailAccountId: mailbox.id, externalThreadId: `thread-${index}`, coverageStatus: "UNCOVERED", lastInboundAt: TEN_HOURS_AGO(), lastMessageAt: new Date() } });
  }
  return workspaceId;
}

describe("aggregate dashboard workspace scope", () => {
  it("counts only the selected workspace's teams when X-Workspace-Id is sent", async () => {
    const owner = await createUserOnPlan("pro");
    const firstWorkspaceId = await createWorkspaceWithOpenThreads(owner.id, 1);
    await createWorkspaceWithOpenThreads(owner.id, 2);
    const response = await authenticatedAgent(owner).get(AGGREGATE_PATH).set("X-Workspace-Id", firstWorkspaceId);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ totalTeams: 1, totalOpenThreads: 1 });
  });

  it("lists teams with overdue threads as impactedTeams", async () => {
    const owner = await createUserOnPlan("pro");
    const workspaceId = await createWorkspaceWithOpenThreads(owner.id, 2);
    const response = await authenticatedAgent(owner).get(AGGREGATE_PATH).set("X-Workspace-Id", workspaceId);
    expect(response.body).toMatchObject({ totalOverdue: 2, impactedTeams: [{ teamName: "Team", overdueCount: 2 }] });
  });

  it("covers every workspace when no workspace is selected", async () => {
    const owner = await createUserOnPlan("pro");
    await createWorkspaceWithOpenThreads(owner.id, 1);
    await createWorkspaceWithOpenThreads(owner.id, 2);
    const response = await authenticatedAgent(owner).get(AGGREGATE_PATH);
    expect(response.body).toMatchObject({ totalTeams: 2, totalOpenThreads: 3 });
  });

  it("rejects a workspace the user has no team in", async () => {
    const owner = await createUserOnPlan("pro");
    await createWorkspaceWithOpenThreads(owner.id, 1);
    const foreignWorkspaceId = await createWorkspaceWithOpenThreads((await createUserOnPlan("pro")).id, 1);
    const response = await authenticatedAgent(owner).get(AGGREGATE_PATH).set("X-Workspace-Id", foreignWorkspaceId);
    expect(response.status).toBe(403);
  });
});
