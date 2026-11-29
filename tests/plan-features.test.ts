import { beforeEach, describe, expect, it } from "vitest";
import { clampStartToStrictestTeamHistory, clampStartToTeamHistory } from "../src/services/history-window.service";
import { authenticatedAgent, connectMailbox, createFolder, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";

beforeEach(resetCustomerData);

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const ONE_YEAR_AGO = () => new Date(Date.now() - 365 * MILLISECONDS_PER_DAY);

async function ownerWithTeam(planSlug: string) {
  const owner = await createUserOnPlan(planSlug);
  return { owner, ...(await createWorkspaceWithTeam(owner.id)) };
}

function daysBetween(earlier: Date, later: Date): number {
  return Math.round((later.getTime() - earlier.getTime()) / MILLISECONDS_PER_DAY);
}

describe("weekly reports", () => {
  it("Starter cannot enable weekly reports", async () => {
    const { owner, teamId } = await ownerWithTeam("starter");
    const response = await authenticatedAgent(owner).put(`/api/teams/${teamId}`).send({ settings: { weeklyReportEnabled: true } });
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ feature: "weekly_reports", plan: "starter" });
  });

  it("Pro can enable weekly reports", async () => {
    const { owner, teamId } = await ownerWithTeam("pro");
    const response = await authenticatedAgent(owner).put(`/api/teams/${teamId}`).send({ settings: { weeklyReportEnabled: true } });
    expect(response.status).toBe(200);
  });

  it("Starter can still disable weekly reports", async () => {
    const { owner, teamId } = await ownerWithTeam("starter");
    const response = await authenticatedAgent(owner).put(`/api/teams/${teamId}`).send({ settings: { weeklyReportEnabled: false } });
    expect(response.status).toBe(200);
  });
});

describe("folder monitoring", () => {
  async function toggleFolder(planSlug: string, monitored: boolean) {
    const { owner, teamId } = await ownerWithTeam(planSlug);
    const folder = await createFolder(teamId, (await connectMailbox(teamId, "box@company.test")).id, "Escalations");
    return authenticatedAgent(owner).patch(`/api/folders/${folder.id}/monitored`).send({ monitored });
  }

  it("Starter cannot turn on folder monitoring", async () => {
    const response = await toggleFolder("starter", true);
    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ feature: "folder_monitoring" });
  });

  it("Starter can turn folder monitoring off", async () => {
    expect((await toggleFolder("starter", false)).status).toBe(200);
  });

  it("Pro can turn on folder monitoring", async () => {
    expect((await toggleFolder("pro", true)).status).toBe(200);
  });
});

describe("history window", () => {
  it("Starter history is limited to 30 days", async () => {
    const { teamId } = await ownerWithTeam("starter");
    expect(daysBetween(await clampStartToTeamHistory(teamId, ONE_YEAR_AGO()), new Date())).toBe(30);
  });

  it("Pro history is limited to 90 days", async () => {
    const { teamId } = await ownerWithTeam("pro");
    expect(daysBetween(await clampStartToTeamHistory(teamId, ONE_YEAR_AGO()), new Date())).toBe(90);
  });

  it("Pro+ history is unlimited", async () => {
    const { teamId } = await ownerWithTeam("pro_plus");
    const requestedStart = ONE_YEAR_AGO();
    expect(await clampStartToTeamHistory(teamId, requestedStart)).toEqual(requestedStart);
  });

  it("a start date inside the window is left unchanged", async () => {
    const { teamId } = await ownerWithTeam("starter");
    const lastWeek = new Date(Date.now() - 7 * MILLISECONDS_PER_DAY);
    expect(await clampStartToTeamHistory(teamId, lastWeek)).toEqual(lastWeek);
  });

  it("cross-team aggregates use the strictest window", async () => {
    const starterTeam = await ownerWithTeam("starter");
    const proPlusTeam = await ownerWithTeam("pro_plus");
    const clamped = await clampStartToStrictestTeamHistory([starterTeam.teamId, proPlusTeam.teamId], ONE_YEAR_AGO());
    expect(daysBetween(clamped, new Date())).toBe(30);
  });
});
