import { config } from "../config/env";
import { ResendEmailProvider } from "../lib/resend-email-provider";
import { EmailMessage, EmailProvider, EmailRecipient, EmailSendResult } from "../types/email-provider";

let cachedProvider: EmailProvider | null = null;

function createEmailProvider(): EmailProvider {
  return new ResendEmailProvider(config.resend.apiKey);
}

export function getEmailProvider(): EmailProvider {
  if (!cachedProvider) cachedProvider = createEmailProvider();
  return cachedProvider;
}

export async function sendEmail(message: EmailMessage): Promise<EmailSendResult> {
  return getEmailProvider().send(message);
}

export function getDefaultSender(): EmailRecipient {
  return { name: config.email.fromName, address: config.email.fromAddress };
}

export function getReportsSender(): EmailRecipient {
  return { name: config.email.fromName, address: config.email.reportsFromAddress };
}
