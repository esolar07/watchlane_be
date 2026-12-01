import { prisma } from "../lib/prisma";
import { TRIAL_PLAN_SLUG, trialEndDateFrom } from "../config/trial";
import { invalidateForUser } from "./entitlements.service";

export async function startTrialIfEligible(userId: string): Promise<boolean> {
  const trialPlan = await prisma.plan.findUniqueOrThrow({ where: { slug: TRIAL_PLAN_SLUG }, select: { id: true } });
  const startedAt = new Date();
  const neverPlannedOrTrialed = { id: userId, currentPlanId: null, trialStartedAt: null };
  const { count } = await prisma.user.updateMany({ where: neverPlannedOrTrialed, data: { currentPlanId: trialPlan.id, trialStartedAt: startedAt, trialEndsAt: trialEndDateFrom(startedAt) } });
  if (count > 0) await invalidateForUser(userId);
  return count > 0;
}
