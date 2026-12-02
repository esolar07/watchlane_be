import { beforeEach, describe, expect, it, vi } from "vitest";

const sendThroughResend = vi.fn();
vi.mock("resend", () => ({ Resend: vi.fn(() => ({ emails: { send: sendThroughResend } })) }));

const { ResendEmailProvider } = await import("../src/lib/resend-email-provider");
const { EmailDeliveryError } = await import("../src/lib/email-delivery-error");

const WELCOME_MESSAGE = {
  from: { name: "Watchlane", address: "hello@watchlane.test" },
  to: [{ name: "New Owner", address: "owner@company.test" }, { address: "second@company.test" }],
  subject: "Welcome",
  html: "<p>Hi</p>",
};

beforeEach(() => sendThroughResend.mockReset());

describe("Resend email provider", () => {
  it("sends formatted sender and recipients and returns the Resend id", async () => {
    sendThroughResend.mockResolvedValue({ data: { id: "resend-email-id" }, error: null });
    const result = await new ResendEmailProvider("api-key").send(WELCOME_MESSAGE);
    expect(sendThroughResend).toHaveBeenCalledWith({ from: "Watchlane <hello@watchlane.test>", to: ["New Owner <owner@company.test>", "second@company.test"], subject: "Welcome", html: "<p>Hi</p>" });
    expect(result).toEqual({ id: "resend-email-id", provider: "resend" });
  });

  it("throws when Resend reports an error", async () => {
    sendThroughResend.mockResolvedValue({ data: null, error: { name: "validation_error", message: "Invalid from address" } });
    await expect(new ResendEmailProvider("api-key").send(WELCOME_MESSAGE)).rejects.toThrow("validation_error: Invalid from address");
  });

  it("omits missing error details from the thrown message", async () => {
    sendThroughResend.mockResolvedValue({ data: null, error: { message: "This API key is not authorized to send emails from gmail.com" } });
    await expect(new ResendEmailProvider("api-key").send(WELCOME_MESSAGE)).rejects.toThrow(/^Resend failed to send email: This API key is not authorized/);
  });

  it("passes the idempotency key to Resend as a request option", async () => {
    sendThroughResend.mockResolvedValue({ data: { id: "resend-email-id" }, error: null });
    await new ResendEmailProvider("api-key").send({ ...WELCOME_MESSAGE, idempotencyKey: "weekly-report-delivery:1" });
    expect(sendThroughResend).toHaveBeenCalledWith(expect.not.objectContaining({ idempotencyKey: expect.anything() }), { idempotencyKey: "weekly-report-delivery:1" });
  });

  it("classifies rate limits as retryable and validation errors as permanent", async () => {
    sendThroughResend.mockResolvedValueOnce({ data: null, error: { name: "rate_limit_exceeded", statusCode: 429, message: "Too many requests" } });
    sendThroughResend.mockResolvedValueOnce({ data: null, error: { name: "validation_error", statusCode: 422, message: "Invalid to" } });
    const rateLimited = await new ResendEmailProvider("api-key").send(WELCOME_MESSAGE).catch((error) => error);
    const invalid = await new ResendEmailProvider("api-key").send(WELCOME_MESSAGE).catch((error) => error);
    expect(rateLimited).toBeInstanceOf(EmailDeliveryError);
    expect([rateLimited.retryable, invalid.retryable]).toEqual([true, false]);
  });
});
