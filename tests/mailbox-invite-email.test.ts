import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendMailboxConnectInviteEmail } from "../src/services/email-notifications.service";
import { buildMailboxConnectInviteEmail } from "../src/lib/email-templates/mailbox-invite";
import { authenticatedAgent, createUserOnPlan, createWorkspaceWithTeam, resetCustomerData } from "./helpers";

beforeEach(async () => {
  await resetCustomerData();
  vi.mocked(sendMailboxConnectInviteEmail).mockClear();
});

const INVITE = { teamName: "Support & Success", inviterName: "Ada Lovelace", inviteUrl: "https://api.watchlane.test/invite/mailbox/token-123" };

describe("mailbox invite email content", () => {
  it("fills every placeholder and points the button at the invite link", () => {
    const { html, subject } = buildMailboxConnectInviteEmail(INVITE);
    expect(html).not.toMatch(/\{\{\w+\}\}/);
    expect(html).toContain('href="https://api.watchlane.test/invite/mailbox/token-123"');
    expect(html).toContain("Hi there,");
    expect(html).toContain("Support &amp; Success");
    expect(subject).toBe("Ada Lovelace invited you to connect your mailbox to Support & Success");
  });

  it("includes the invite link in the plain-text version", () => {
    expect(buildMailboxConnectInviteEmail(INVITE).text).toContain("Connect your Outlook mailbox: https://api.watchlane.test/invite/mailbox/token-123");
  });
});

describe("mailbox invite delivery", () => {
  it("sends the invite with the inviting user, team and link", async () => {
    const owner = await createUserOnPlan("pro");
    const { teamId } = await createWorkspaceWithTeam(owner.id);
    const response = await authenticatedAgent(owner).post(`/api/teams/${teamId}/mailbox-invites`).send({ sendToEmail: "Rep@Company.test" });
    expect(response.status).toBe(201);
    expect(sendMailboxConnectInviteEmail).toHaveBeenCalledExactlyOnceWith({ recipientEmail: "rep@company.test", teamId, inviterUserId: owner.id, inviteUrl: response.body.url });
  });
});
