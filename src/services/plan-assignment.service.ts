import { prisma } from "../lib/prisma";
import { invalidateForUser } from "./entitlements.service";

/** Puts the user on a plan and ends any free trial. The workspaces they own follow immediately. */
export async function assignPlanToUser(userId: string, planId: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { currentPlanId: planId, trialEndsAt: null } });
  await invalidateForUser(userId);
}

/** Takes the user off their plan. Workspaces and data are kept; access is locked until a plan returns. */
export async function removePlanFromUser(userId: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { currentPlanId: null } });
  await invalidateForUser(userId);
}
