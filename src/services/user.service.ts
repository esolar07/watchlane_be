import { prisma } from "../lib/prisma";
import { ensureUserHasWorkspace, ensureUserHasFirstTeam, defaultWorkspaceName } from "./workspace.service";
import { startTrialIfEligible } from "./trial.service";

export async function findOrCreatePlaceholderUser(email: string): Promise<{ id: string }> {
  const normalized = email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: normalized }, select: { id: true } });
  if (existing) return existing;
  return prisma.user.create({ data: { email: normalized }, select: { id: true } });
}

async function upsertUserByEmail(email: string, name?: string) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) return prisma.user.create({ data: { email, name } });
  if (name && name !== existing.name) await prisma.user.update({ where: { id: existing.id }, data: { name } });
  return existing;
}

export async function findOrCreateAccount(email: string, name?: string) {
  const user = await upsertUserByEmail(email, name);
  await startTrialIfEligible(user.id);
  const workspaceId = await ensureUserHasWorkspace(user.id, defaultWorkspaceName(user.name ?? name, email));
  await ensureUserHasFirstTeam(user.id, workspaceId);
  return user;
}
