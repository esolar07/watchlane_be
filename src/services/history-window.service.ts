import { getEntitlements, getEntitlementsByOrg, Entitlements } from "./entitlements.service";
import { MILLISECONDS_PER_DAY } from "../lib/time";

function historyCutoffOf({ features }: Entitlements): Date | null {
  if (features.history_days === null) return null;
  return new Date(Date.now() - features.history_days * MILLISECONDS_PER_DAY);
}

async function historyCutoffForTeam(teamId: string): Promise<Date | null> {
  return historyCutoffOf(await getEntitlementsByOrg(teamId));
}

export async function historyCutoffForWorkspace(workspaceId: string): Promise<Date | null> {
  return historyCutoffOf(await getEntitlements(workspaceId));
}

function laterOf(startDate: Date, cutoff: Date | null): Date {
  return cutoff && cutoff > startDate ? cutoff : startDate;
}

export function clampStartToCutoff(startDate: Date, cutoff: Date | null): Date {
  return laterOf(startDate, cutoff);
}

export async function clampStartToTeamHistory(teamId: string, startDate: Date): Promise<Date> {
  return laterOf(startDate, await historyCutoffForTeam(teamId));
}

export async function clampStartToStrictestTeamHistory(teamIds: string[], startDate: Date): Promise<Date> {
  const cutoffs = await Promise.all(teamIds.map(historyCutoffForTeam));
  return cutoffs.reduce(laterOf, startDate);
}
