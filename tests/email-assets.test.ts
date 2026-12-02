import { afterEach, describe, expect, it } from "vitest";
import { config } from "../src/config/env";
import { darkLogoUrl, lightLogoUrl } from "../src/lib/email-templates/email-assets";
import { buildWelcomeEmail } from "../src/lib/email-templates/welcome";
import { buildMailboxConnectInviteEmail } from "../src/lib/email-templates/mailbox-invite";

const emailConfig = config.email as { assetsBaseUrl: string; lightLogo: string; darkLogo: string };
const original = { ...emailConfig };

afterEach(() => Object.assign(emailConfig, original));

describe("email logo URLs", () => {
  it("resolves logo file names against the email assets base URL", () => {
    Object.assign(emailConfig, { assetsBaseUrl: "https://cdn.watchlane.test/", lightLogo: "/light.png", darkLogo: "dark.png" });
    expect([lightLogoUrl(), darkLogoUrl()]).toEqual(["https://cdn.watchlane.test/light.png", "https://cdn.watchlane.test/dark.png"]);
  });

  it("uses absolute logo URLs as given", () => {
    Object.assign(emailConfig, { lightLogo: "https://assets.example.test/logo.png" });
    expect(lightLogoUrl()).toBe("https://assets.example.test/logo.png");
  });

  it("puts the light logo PNG in the welcome and mailbox invite emails", () => {
    const welcome = buildWelcomeEmail({ firstName: "Ana" }).html!;
    const invite = buildMailboxConnectInviteEmail({ teamName: "Support", inviterName: "Ana", inviteUrl: "https://app.test/invite" }).html!;
    for (const html of [welcome, invite]) {
      expect(html).toContain(`src="${lightLogoUrl()}"`);
      expect(html).not.toContain("logo-wordmark.svg");
    }
  });
});
