import { beforeEach, describe, expect, it, vi } from "vitest";

const sendThroughResend = vi.fn();
vi.mock("resend", () => ({ Resend: vi.fn(() => ({ emails: { send: sendThroughResend } })) }));

const { ResendEmailProvider } = await import("../src/lib/resend-email-provider");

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
});
