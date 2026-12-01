import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendWelcomeEmail } from "../src/services/email-notifications.service";
import { findOrCreateAccount } from "../src/services/user.service";
import { buildWelcomeEmail } from "../src/lib/email-templates/welcome";
import { authenticatedAgent, resetCustomerData } from "./helpers";

beforeEach(async () => {
  await resetCustomerData();
  vi.mocked(sendWelcomeEmail).mockClear();
});

describe("welcome email delivery", () => {
  it("is sent once when a new account starts its trial", async () => {
    const account = await findOrCreateAccount("newcomer@company.test", "Ada Lovelace");
    expect(sendWelcomeEmail).toHaveBeenCalledExactlyOnceWith(account.id);
  });

  it("is not sent again on later sign-ins or when a workspace is created", async () => {
    const account = await findOrCreateAccount("newcomer@company.test", "Ada Lovelace");
    await findOrCreateAccount("newcomer@company.test", "Ada Lovelace");
    await authenticatedAgent(account).post("/api/workspaces").send({ name: "First" });
    expect(sendWelcomeEmail).toHaveBeenCalledTimes(1);
  });
});

describe("welcome email content", () => {
  it("greets the recipient by first name in both HTML and text", () => {
    const email = buildWelcomeEmail({ firstName: "Ada" });
    expect(email.html).toContain("Hi Ada,");
    expect(email.html).not.toContain("{{first_name}}");
    expect(email.text).toMatch(/^Hi Ada,/);
  });

  it("escapes HTML in the first name", () => {
    expect(buildWelcomeEmail({ firstName: "<b>Ada</b>" }).html).toContain("Hi &lt;b&gt;Ada&lt;/b&gt;,");
  });
});
