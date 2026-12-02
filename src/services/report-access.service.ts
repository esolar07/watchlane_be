import { prisma } from "../lib/prisma";
import { HttpError, NotAuthorizedError } from "../lib/errors";
import { resolveMailboxOwnerName } from "../lib/mailbox-owner";
import type { MailboxType, ReportMailbox, ReportViewer } from "../types/reporting";
import type { Prisma } from "../generated/prisma/client";

const MAILBOX_NOT_FOUND = "Mailbox not found";
const RECIPIENT_USER_SELECT = { id: true, email: true, name: true } as const;

export interface EligibleRecipient {
  userId: string;
  email: string;
  name: string | null;
  role: "OWNER" | "ADMIN";
}

const REPORT_MANAGER_ROLES = ["OWNER", "ADMIN"];

const REPORT_MAILBOX_SELECT = {
  id: true, emailAddress: true, userId: true, teamId: true,
  user: { select: { name: true } }, team: { select: { name: true } },
} as const;

type ReportMailboxRow = Prisma.EmailAccountGetPayload<{ select: typeof REPORT_MAILBOX_SELECT }>;

export function canManageReports(viewer: ReportViewer): boolean {
  return REPORT_MANAGER_ROLES.includes(viewer.role);
}

export function assertCanManageReports(viewer: ReportViewer): void {
  if (!canManageReports(viewer)) throw new NotAuthorizedError("Only workspace owners and admins can manage reports");
}

export function accessibleMailboxFilter(viewer: ReportViewer): Prisma.EmailAccountWhereInput {
  const teamMembership = canManageReports(viewer) ? {} : { members: { some: { userId: viewer.userId } } };
  return { team: { workspaceId: viewer.workspaceId, ...teamMembership } };
}

export async function listAccessibleMailboxes(viewer: ReportViewer, mailboxType?: MailboxType): Promise<ReportMailbox[]> {
  const typeFilter = mailboxType ? { userId: mailboxType === "shared" ? null : { not: null } } : {};
  const rows = await prisma.emailAccount.findMany({ where: { ...accessibleMailboxFilter(viewer), ...typeFilter }, select: REPORT_MAILBOX_SELECT, orderBy: { createdAt: "asc" } });
  return rows.map(toReportMailbox);
}

export async function findAccessibleMailbox(viewer: ReportViewer, mailboxId: string): Promise<ReportMailbox> {
  const row = await prisma.emailAccount.findFirst({ where: { id: mailboxId, ...accessibleMailboxFilter(viewer) }, select: REPORT_MAILBOX_SELECT });
  if (!row) throw new HttpError(404, MAILBOX_NOT_FOUND);
  return toReportMailbox(row);
}

export async function listWorkspaceMailboxes(workspaceId: string): Promise<ReportMailbox[]> {
  const rows = await prisma.emailAccount.findMany({ where: { team: { workspaceId } }, select: REPORT_MAILBOX_SELECT, orderBy: { createdAt: "asc" } });
  return rows.map(toReportMailbox);
}

export function toReportMailbox(row: ReportMailboxRow): ReportMailbox {
  const mailboxType: MailboxType = row.userId ? "personal" : "shared";
  return { id: row.id, emailAddress: row.emailAddress, ownerName: resolveMailboxOwnerName(row.user), mailboxType, teamId: row.teamId, teamName: row.team.name };
}

export async function listEligibleReportRecipients(workspaceId: string): Promise<EligibleRecipient[]> {
  const workspace = await prisma.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
    select: { owner: { select: RECIPIENT_USER_SELECT }, members: { where: { role: "ADMIN" }, select: { user: { select: RECIPIENT_USER_SELECT } }, orderBy: { createdAt: "asc" } } },
  });
  const owner = { ...toRecipient(workspace.owner), role: "OWNER" as const };
  return [owner, ...workspace.members.map((member) => ({ ...toRecipient(member.user), role: "ADMIN" as const }))];
}

function toRecipient(user: { id: string; email: string; name: string | null }) {
  return { userId: user.id, email: user.email.toLowerCase(), name: user.name };
}
