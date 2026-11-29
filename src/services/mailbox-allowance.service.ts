import { prisma } from "../lib/prisma";
import type { EmailProvider } from "../generated/prisma/client";
import { assertWithinLimit } from "./entitlements.service";

export async function countWorkspaceMailboxes(workspaceId: string): Promise<number> {
  const distinctMailboxes = await prisma.emailAccount.groupBy({
    by: ["provider", "emailAddress"],
    where: { team: { workspaceId } },
  });
  return distinctMailboxes.length;
}

async function isMailboxConnectedInWorkspace(workspaceId: string, provider: EmailProvider, emailAddress: string): Promise<boolean> {
  const existing = await prisma.emailAccount.findFirst({
    where: { provider, emailAddress, team: { workspaceId } },
    select: { id: true },
  });
  return existing !== null;
}

export async function assertMailboxAllowance(teamId: string, provider: EmailProvider, emailAddress: string): Promise<void> {
  const { workspaceId } = await prisma.team.findUniqueOrThrow({ where: { id: teamId }, select: { workspaceId: true } });
  if (await isMailboxConnectedInWorkspace(workspaceId, provider, emailAddress)) return;
  await assertWithinLimit(workspaceId, "mailbox_limit", await countWorkspaceMailboxes(workspaceId));
}
