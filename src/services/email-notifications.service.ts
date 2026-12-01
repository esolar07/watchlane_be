import { prisma } from "../lib/prisma";
import { config } from "../config/env";
import { sendEmail } from "./email.service";
import { buildWelcomeEmail } from "../lib/email-templates/welcome";
import { buildMailboxConnectInviteEmail } from "../lib/email-templates/mailbox-invite";
import { EmailRecipient } from "../types/email-provider";

function getDefaultSender(): EmailRecipient {
  return { name: config.email.fromName, address: config.email.fromAddress };
}

function resolveDisplayName(name: string | null, email: string): string {
  const trimmed = name?.trim();
  return trimmed ? trimmed : email;
}

function resolveFirstName(name: string | null, email: string): string {
  const firstWord = name?.trim().split(/\s+/)[0];
  return firstWord ? firstWord : email.split("@")[0];
}

export async function sendWelcomeEmail(userId: string): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, name: true } });
  const content = buildWelcomeEmail({ firstName: resolveFirstName(user.name, user.email) });
  const recipient: EmailRecipient = { name: user.name ?? undefined, address: user.email };
  await sendEmail({ from: getDefaultSender(), to: [recipient], ...content });
}

export type MailboxInviteDelivery = {
  recipientEmail: string;
  teamId: string;
  inviterUserId: string;
  inviteUrl: string;
};

async function loadInviteParties(teamId: string, inviterUserId: string) {
  const team = await prisma.team.findUniqueOrThrow({ where: { id: teamId }, select: { name: true } });
  const inviter = await prisma.user.findUniqueOrThrow({ where: { id: inviterUserId }, select: { name: true, email: true } });
  return { teamName: team.name, inviterName: resolveDisplayName(inviter.name, inviter.email) };
}

export async function sendMailboxConnectInviteEmail(delivery: MailboxInviteDelivery): Promise<void> {
  const parties = await loadInviteParties(delivery.teamId, delivery.inviterUserId);
  const content = buildMailboxConnectInviteEmail({ ...parties, inviteUrl: delivery.inviteUrl });
  await sendEmail({ from: getDefaultSender(), to: [{ address: delivery.recipientEmail }], ...content });
}
