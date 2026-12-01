import request from "supertest";
import { prisma } from "../src/lib/prisma";
import { signToken } from "../src/lib/jwt";
import { invalidateAll } from "../src/services/entitlements.service";
import { app } from "../src/app";

const PRESERVED_TABLES = ["Plan", "PlanFeature", "_prisma_migrations"];

export async function resetCustomerData(): Promise<void> {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
  const customerTables = tables.map((t) => `"${t.tablename}"`).filter((name) => !PRESERVED_TABLES.includes(name.slice(1, -1)));
  await prisma.$executeRawUnsafe(`TRUNCATE ${customerTables.join(", ")} CASCADE`);
  invalidateAll();
}

let userSequence = 0;

export async function createUserOnPlan(planSlug: string | null) {
  userSequence += 1;
  const plan = planSlug ? await prisma.plan.findUniqueOrThrow({ where: { slug: planSlug } }) : null;
  return prisma.user.create({ data: { email: `user${userSequence}@example.test`, currentPlanId: plan?.id ?? null } });
}

export async function createWorkspaceWithTeam(ownerUserId: string) {
  const workspace = await prisma.workspace.create({ data: { name: "Workspace", ownerUserId } });
  const team = await prisma.team.create({ data: { name: "Team", workspaceId: workspace.id } });
  await prisma.teamMember.create({ data: { userId: ownerUserId, teamId: team.id, role: "OWNER" } });
  return { workspaceId: workspace.id, teamId: team.id };
}

export function connectMailbox(teamId: string, emailAddress: string) {
  return prisma.emailAccount.create({ data: { teamId, provider: "MICROSOFT", emailAddress, accessToken: "encrypted-access-token" } });
}

export function createFolder(teamId: string, emailAccountId: string, name: string) {
  return prisma.emailFolder.create({ data: { teamId, emailAccountId, externalId: `external-${name}`, name, path: name, monitored: false } });
}

export function authenticatedAgent(user: { id: string; email: string }) {
  const cookie = `token=${signToken({ userId: user.id, email: user.email })}`;
  return {
    get: (path: string) => request(app).get(path).set("Cookie", cookie),
    post: (path: string) => request(app).post(path).set("Cookie", cookie),
    put: (path: string) => request(app).put(path).set("Cookie", cookie),
    patch: (path: string) => request(app).patch(path).set("Cookie", cookie),
    delete: (path: string) => request(app).delete(path).set("Cookie", cookie),
  };
}
