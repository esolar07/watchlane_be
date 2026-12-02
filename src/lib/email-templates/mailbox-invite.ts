import { EmailMessage } from "../../types/email-provider";
import { fillHtmlTemplate } from "./fill-template";
import { lightLogoUrl } from "./email-assets";
import { MAILBOX_INVITE_EMAIL_HTML } from "./mailbox-invite-html";

const UNKNOWN_RECIPIENT_GREETING_NAME = "there";

type MailboxInviteContext = {
  teamName: string;
  inviterName: string;
  inviteUrl: string;
};

function buildTextBody(ctx: MailboxInviteContext): string {
  return [
    `Hi ${UNKNOWN_RECIPIENT_GREETING_NAME},`,
    `${ctx.inviterName} invited you to connect your mailbox to ${ctx.teamName} on Watchlane.`,
    "Watchlane helps your organization monitor customer email response times, identify conversations that need attention, and stay on top of SLA commitments.",
    `Connect your Outlook mailbox: ${ctx.inviteUrl}`,
    "Your team can continue working directly in Outlook. Watchlane works alongside your existing workflow.",
    "If you weren't expecting this invitation, you can safely ignore this email.",
    "Never miss a customer email again.\n\nThe Watchlane Team",
  ].join("\n\n");
}

function buildHtmlBody(ctx: MailboxInviteContext): string {
  return fillHtmlTemplate(MAILBOX_INVITE_EMAIL_HTML, {
    first_name: UNKNOWN_RECIPIENT_GREETING_NAME,
    organization_name: ctx.teamName,
    inviter_name: ctx.inviterName,
    invite_url: ctx.inviteUrl,
    logo_url: lightLogoUrl(),
  });
}

export function buildMailboxConnectInviteEmail(ctx: MailboxInviteContext): Omit<EmailMessage, "from" | "to"> {
  return {
    subject: `${ctx.inviterName} invited you to connect your mailbox to ${ctx.teamName}`,
    text: buildTextBody(ctx),
    html: buildHtmlBody(ctx),
  };
}
