import { EmailMessage } from "../../types/email-provider";
import { fillHtmlTemplate } from "./fill-template";
import { WELCOME_EMAIL_HTML } from "./welcome-html";
import { lightLogoUrl } from "./email-assets";

type WelcomeContext = {
  firstName: string;
};

function buildTextBody(ctx: WelcomeContext): string {
  return [
    `Hi ${ctx.firstName},`,
    "Welcome to Watchlane! We're glad you're here. Your 7-day free trial has started.",
    "Watchlane helps your team stay on top of customer emails, monitor response times, and make sure important conversations never fall through the cracks.",
    "With Watchlane, you can:\n1. Monitor your inboxes: see which customer conversations are open, overdue, or approaching their SLA.\n2. Stay ahead of missed responses: identify emails that need attention before they become problems.\n3. Improve team accountability: understand how your team is managing customer communications.\n4. Track performance: measure response times and monitor SLA performance over time.",
    "Let's get your workspace set up. Your next step is to connect your Outlook mailbox so Watchlane can begin monitoring your customer email activity: https://getwatchlane.com",
    "Your team can continue working directly in Outlook. Watchlane provides the operational visibility behind the scenes.",
    "Thanks for choosing Watchlane.\nNever miss a customer email again.\n\nThe Watchlane Team\n\nNeed help getting started? Contact us at support@getwatchlane.com.",
  ].join("\n\n");
}

export function buildWelcomeEmail(ctx: WelcomeContext): Omit<EmailMessage, "from" | "to"> {
  return {
    subject: "Welcome to Watchlane",
    text: buildTextBody(ctx),
    html: fillHtmlTemplate(WELCOME_EMAIL_HTML, { first_name: ctx.firstName, logo_url: lightLogoUrl() }),
  };
}
