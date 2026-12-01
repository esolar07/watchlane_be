import { config } from "../config/env";
import { ResendEmailProvider } from "../lib/resend-email-provider";
import { EmailMessage, EmailProvider, EmailSendResult } from "../types/email-provider";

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
