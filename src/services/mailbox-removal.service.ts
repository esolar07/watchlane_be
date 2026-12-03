import { prisma } from "../lib/prisma";
import { HttpError, NotAuthorizedError } from "../lib/errors";
import type { TeamRole } from "../generated/prisma/client";
import { assertActivePlanForTeam } from "./entitlements.service";

const MAILBOX_MANAGER_ROLES: TeamRole[] = ["OWNER", "ADMIN"];
const MAILBOX_NOT_FOUND = "Email account not found";

async function findMailbox(emailAccountId: string) {
  const mailbox = await prisma.emailAccount.findUnique({ where: { id: emailAccountId }, select: { id: true, userId: true, teamId: true } });
  if (!mailbox) throw new HttpError(404, MAILBOX_NOT_FOUND);
  return mailbox;
}

async function findRoleInTeam(userId: string, teamId: string): Promise<TeamRole> {
  const membership = await prisma.teamMember.findFirst({ where: { userId, teamId }, select: { role: true } });
  if (!membership) throw new HttpError(404, MAILBOX_NOT_FOUND);
  return membership.role;
}

function assertMayRemoveMailbox(userId: string, role: TeamRole, mailboxOwnerUserId: string | null): void {
  const isManager = MAILBOX_MANAGER_ROLES.includes(role);
  if (!isManager && userId !== mailboxOwnerUserId) throw new NotAuthorizedError("Only admins or the mailbox owner can remove this mailbox");
}

function deleteMailboxAndHistory(emailAccountId: string) {
  const ownedByMailbox = { thread: { emailAccountId } };
  return prisma.$transaction([
    prisma.alert.deleteMany({ where: ownedByMailbox }),
    prisma.evaluation.deleteMany({ where: ownedByMailbox }),
    prisma.message.deleteMany({ where: ownedByMailbox }),
    prisma.thread.deleteMany({ where: { emailAccountId } }),
    prisma.emailAccount.delete({ where: { id: emailAccountId } }),
  ]);
}

export async function removeMailbox(userId: string, emailAccountId: string): Promise<void> {
  const mailbox = await findMailbox(emailAccountId);
  const role = await findRoleInTeam(userId, mailbox.teamId);
  assertMayRemoveMailbox(userId, role, mailbox.userId);
  await assertActivePlanForTeam(mailbox.teamId);
  await deleteMailboxAndHistory(mailbox.id);
}
