import { Resend, type CreateEmailOptions } from "resend";
import { EmailMessage, EmailProvider, EmailRecipient, EmailSendResult } from "../types/email-provider";

function formatRecipient(recipient: EmailRecipient): string {
  if (!recipient.name) return recipient.address;
  return `${recipient.name} <${recipient.address}>`;
}

function buildResendPayload(message: EmailMessage): CreateEmailOptions {
  return {
    from: formatRecipient(message.from),
    to: message.to.map(formatRecipient),
    subject: message.subject,
    ...(message.text ? { text: message.text } : {}),
    ...(message.html ? { html: message.html } : {}),
  } as CreateEmailOptions;
}

function describeResendError(error: { name?: string; statusCode?: number | null; message: string }): string {
  const labels = [error.name, error.statusCode].filter((label) => label !== undefined && label !== null);
  return labels.length > 0 ? `${labels.join(" ")}: ${error.message}` : error.message;
}

export class ResendEmailProvider implements EmailProvider {
  private readonly client: Resend;

  constructor(apiKey: string) {
    this.client = new Resend(apiKey);
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const { data, error } = await this.client.emails.send(buildResendPayload(message));
    if (error) throw new Error(`Resend failed to send email: ${describeResendError(error)}`);
    return { id: data?.id ?? "", provider: "resend" };
  }
}
