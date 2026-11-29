import { getEntitlementsByOrg } from "./entitlements.service";

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

async function historyCutoffForTeam(teamId: string): Promise<Date | null> {
  const { features } = await getEntitlementsByOrg(teamId);
  if (features.history_days === null) return null;
  return new Date(Date.now() - features.history_days * MILLISECONDS_PER_DAY);
}

function laterOf(startDate: Date, cutoff: Date | null): Date {
  return cutoff && cutoff > startDate ? cutoff : startDate;
}

export async function clampStartToTeamHistory(teamId: string, startDate: Date): Promise<Date> {
  return laterOf(startDate, await historyCutoffForTeam(teamId));
}

export async function clampStartToStrictestTeamHistory(teamIds: string[], startDate: Date): Promise<Date> {
  const cutoffs = await Promise.all(teamIds.map(historyCutoffForTeam));
  return cutoffs.reduce(laterOf, startDate);
}
