import { prisma } from "../lib/prisma";
import { refreshThreadCoverageAndSla } from "../services/sla-record.service";
import { DEFAULT_SLA_MINUTES } from "../config/sla";
import { buildGeneratedScenarios, DemoScenario, DemoTurn } from "./demo-history-scenarios";
import type { EmailFolder, MessageDirection } from "../generated/prisma/client";

const DEMO_THREAD_PREFIX = "demo-seed-";
const DEMO_ACCOUNT_EMAIL = process.argv.find((arg) => arg.includes("@")) ?? "wl_test_acct_2@outlook.com";
const SHOULD_ONLY_CLEAR = process.argv.includes("--clear");

interface DemoMailbox {
  id: string;
  teamId: string;
  emailAddress: string;
  inboxFolder: EmailFolder;
  sentFolder: EmailFolder;
}

const DEMO_SCENARIOS: DemoScenario[] = [
  { subject: "Wrong item received in order #10394", customerEmail: "maria.lopez@harborlinehome.com", startedHoursAgo: 1, turns: [["in", 0, "Hi, we received a box of 12 desk lamps instead of the floor lamps we ordered. Can you arrange an exchange?"]] },
  { subject: "Shipment delayed – need ETA", customerEmail: "ops@brightpath-logistics.com", startedHoursAgo: 2, turns: [["in", 0, "Our pallet shipment was due yesterday and tracking hasn't updated. Can you give us an ETA? Our warehouse team is waiting."]] },
  { subject: "Invoice #4821 shows wrong billing address", customerEmail: "dana.whitfield@brightpath-logistics.com", startedHoursAgo: 3, turns: [["in", 0, "The latest invoice still has our old Denver address. Could you update it to our Austin office?"], ["out", 22, "Thanks Dana, I've updated the billing address and re-issued invoice #4821 to your inbox."]] },
  { subject: "Pricing for enterprise tier", customerEmail: "j.okafor@cobaltridge.io", startedHoursAgo: 6, turns: [["in", 0, "We're evaluating moving 150 users to the enterprise tier. Can you send pricing and volume discounts?"]] },
  { subject: "Question about user permissions", customerEmail: "it-admin@meadowfieldclinic.org", startedHoursAgo: 9, turns: [["in", 0, "Is it possible to give our front-desk staff read-only access to reports?"], ["out", 300, "Yes — assign them the Viewer role under Settings → Team. Happy to walk you through it on a call."]] },
  { subject: "Account locked after too many attempts", customerEmail: "p.nguyen@summitcreekdental.com", startedHoursAgo: 14, turns: [["in", 0, "I'm locked out of the admin account and we can't process patient check-ins. Please help ASAP."]] },
  { subject: "Can we add two more seats to our plan?", customerEmail: "finance@lumenarchitects.co", startedHoursAgo: 26, turns: [["in", 0, "We have two new hires starting Monday. Can we add two seats mid-cycle?"], ["out", 45, "Absolutely — I've added two seats; the prorated charge will appear on your next invoice."], ["in", 90, "Perfect, thank you! Will they get the welcome email automatically?"], ["out", 110, "They will, as soon as you invite them from the Team page."]] },
  { subject: "URGENT: Dashboard not loading for our team", customerEmail: "rachel.kim@cobaltridge.io", startedHoursAgo: 30, turns: [["in", 0, "None of our team can load the dashboard since this morning — just a spinning loader. This is blocking our weekly review."], ["out", 720, "Sorry for the delay Rachel. A caching issue affected a subset of accounts; it's resolved now. Please hard-refresh and let me know."]] },
  { subject: "Follow-up on our proposal", customerEmail: "tom.becker@ironwoodmfg.com", startedHoursAgo: 40, turns: [["in", 0, "Following up on the proposal we sent last week. Any feedback?"], ["out", 60, "Thanks Tom, reviewing with the team today and will get back to you shortly."], ["in", 600, "Great — we need a decision by Friday to lock in Q1 pricing. Can you confirm by then?"]] },
  { subject: "Password reset link not arriving", customerEmail: "s.patel@greenleafgrocers.com", startedHoursAgo: 50, turns: [["in", 0, "I've requested a password reset three times but the email never arrives."], ["out", 15, "I've sent a manual reset link — please check your spam folder too and add our domain to your safe senders."]] },
  { subject: "Cancellation request", customerEmail: "accounts@tidewaterevents.com", startedHoursAgo: 70, turns: [["in", 0, "We'd like to cancel our subscription at the end of this billing period. Please confirm and let us know about data export."]] },
  { subject: "Request for SOC 2 report", customerEmail: "security@northgatefinancial.com", startedHoursAgo: 75, turns: [["in", 0, "Our compliance team needs your latest SOC 2 Type II report before renewal."], ["out", 180, "Attached is our SOC 2 Type II report under NDA. Let me know if you need the bridge letter as well."]] },
  { subject: "Refund request – duplicate charge", customerEmail: "billing@harborlinehome.com", startedHoursAgo: 80, turns: [["in", 0, "We were charged twice for October. Please refund the duplicate payment."], ["out", 1500, "Apologies for the wait — the duplicate charge has been refunded and should post in 3–5 business days."]] },
  { subject: "Onboarding call follow-up", customerEmail: "liam.oconnor@lumenarchitects.co", startedHoursAgo: 100, turns: [["in", 0, "Thanks for the onboarding call! Could you share the slides and recording?"], ["out", 60, "My pleasure Liam — slides and recording are linked here. Reach out anytime."]] },
  { subject: "API rate limit increase", customerEmail: "dev@cobaltridge.io", startedHoursAgo: 130, turns: [["in", 0, "We're hitting the 100 req/min limit during nightly syncs. Can it be raised?"], ["out", 240, "We can raise it to 500 req/min on your plan. Can you confirm your peak volume?"], ["in", 300, "Peak is around 350 req/min."], ["out", 320, "Done — your limit is now 500 req/min, effective immediately."]] },
  { subject: "Feature request: Slack notifications", customerEmail: "hannah.reyes@meadowfieldclinic.org", startedHoursAgo: 160, turns: [["in", 0, "Would love to get alerts in Slack instead of email. Is that on the roadmap?"]] },
  { subject: "Quarterly business review agenda", customerEmail: "tom.becker@ironwoodmfg.com", startedHoursAgo: 170, turns: [["in", 0, "Can you send the agenda for next week's QBR?"], ["out", 95, "Agenda attached — we'll cover usage trends, roadmap, and renewal timeline."]] },
  { subject: "Contract redline comments", customerEmail: "legal@northgatefinancial.com", startedHoursAgo: 190, turns: [["in", 0, "Please see our redlines on sections 4 and 9 of the MSA."], ["out", 900, "Thanks — our legal team accepted section 9 and proposed alternate language for section 4 (attached)."]] },
  { subject: "Export to CSV missing columns", customerEmail: "s.patel@greenleafgrocers.com", startedHoursAgo: 220, turns: [["in", 0, "The CSV export is missing the 'Assigned To' column."], ["out", 30, "Good catch — enable 'Include assignee' in the export dialog. We'll make it default in the next release."]] },
  { subject: "Renewal quote for 2027", customerEmail: "procurement@ironwoodmfg.com", startedHoursAgo: 300, turns: [["in", 0, "Please send a renewal quote for 2027 with a 2-year option."], ["out", 400, "Attached are 1-year and 2-year renewal quotes; the 2-year includes a 12% discount."]] },
  { subject: "SSO configuration failing", customerEmail: "it@tidewaterevents.com", startedHoursAgo: 350, turns: [["in", 0, "Our Okta SAML setup returns 'invalid audience'."], ["out", 1300, "Sorry for the slow reply — the audience URI should be our entity ID, not the ACS URL."], ["in", 1400, "That fixed it, thanks!"], ["out", 1420, "Glad to hear it!"]] },
  { subject: "Integration with HubSpot", customerEmail: "marketing@lumenarchitects.co", startedHoursAgo: 400, turns: [["in", 0, "Do you integrate with HubSpot for contact syncing?"], ["out", 120, "Yes — connect it under Settings → Integrations. Contacts sync every 15 minutes."]] },
  { subject: "Training session for new hires", customerEmail: "hr@summitcreekdental.com", startedHoursAgo: 500, turns: [["in", 0, "Can we schedule a training session for five new front-desk hires?"], ["out", 200, "Of course — here's a booking link with available slots next week."]] },
  { subject: "Data retention policy question", customerEmail: "security@northgatefinancial.com", startedHoursAgo: 620, turns: [["in", 0, "How long do you retain message data after account closure?"], ["out", 50, "Data is retained for 30 days after closure, then permanently deleted. Policy doc attached."]] },
];

async function main(): Promise<void> {
  const mailbox = await loadDemoMailbox(DEMO_ACCOUNT_EMAIL);
  const removedCount = await clearDemoThreads(mailbox.id);
  console.log(`[demo-seed] Removed ${removedCount} existing demo thread(s) from ${mailbox.emailAddress}`);
  if (SHOULD_ONLY_CLEAR) return;
  const scenarios = [...DEMO_SCENARIOS, ...buildGeneratedScenarios(await loadTeamSlaMinutes(mailbox.teamId))];
  for (const [index, scenario] of scenarios.entries()) await createDemoThread(mailbox, scenario, index);
  console.log(`[demo-seed] Created ${scenarios.length} demo thread(s) for ${mailbox.emailAddress}`);
}

async function loadTeamSlaMinutes(teamId: string): Promise<number> {
  const settings = await prisma.teamSettings.findUnique({ where: { teamId }, select: { slaMinutes: true } });
  return settings?.slaMinutes ?? DEFAULT_SLA_MINUTES;
}

async function loadDemoMailbox(emailAddress: string): Promise<DemoMailbox> {
  const account = await prisma.emailAccount.findFirstOrThrow({ where: { emailAddress }, orderBy: { createdAt: "desc" } });
  const inboxFolder = await loadSystemFolder(account.id, "INBOX");
  const sentFolder = await loadSystemFolder(account.id, "SENT_ITEMS");
  return { id: account.id, teamId: account.teamId, emailAddress: account.emailAddress, inboxFolder, sentFolder };
}

function loadSystemFolder(emailAccountId: string, systemKind: "INBOX" | "SENT_ITEMS"): Promise<EmailFolder> {
  return prisma.emailFolder.findFirstOrThrow({ where: { emailAccountId, systemKind } });
}

async function clearDemoThreads(emailAccountId: string): Promise<number> {
  const demoThreadFilter = { emailAccountId, externalThreadId: { startsWith: DEMO_THREAD_PREFIX } };
  await prisma.message.deleteMany({ where: { thread: demoThreadFilter } });
  const deleted = await prisma.thread.deleteMany({ where: demoThreadFilter });
  return deleted.count;
}

async function createDemoThread(mailbox: DemoMailbox, scenario: DemoScenario, index: number): Promise<void> {
  const externalThreadId = `${DEMO_THREAD_PREFIX}${index}`;
  const startedAt = new Date(Date.now() - scenario.startedHoursAgo * 60 * 60 * 1000);
  const messages = scenario.turns.map((turn, turnIndex) => buildDemoMessage(mailbox, scenario, turn, `${externalThreadId}-${turnIndex}`, startedAt));
  const folderIds = [...new Set(messages.map((message) => message.folderId))];
  const lastMessageAt = messages[messages.length - 1].sentAt;
  const thread = await prisma.thread.create({ data: { teamId: mailbox.teamId, emailAccountId: mailbox.id, externalThreadId, subject: scenario.subject, lastMessageAt, folderIds, messages: { create: messages } } });
  await refreshThreadCoverageAndSla(thread.id);
}

function buildDemoMessage(mailbox: DemoMailbox, scenario: DemoScenario, turn: DemoTurn, externalId: string, startedAt: Date) {
  const [direction, minutesAfterStart, body] = turn;
  const isInbound = direction === "in";
  const messageDirection: MessageDirection = isInbound ? "INBOUND" : "OUTBOUND";
  const sender = isInbound ? scenario.customerEmail : mailbox.emailAddress;
  const recipient = isInbound ? mailbox.emailAddress : scenario.customerEmail;
  const folderId = isInbound ? mailbox.inboxFolder.id : mailbox.sentFolder.id;
  return { teamId: mailbox.teamId, externalId, direction: messageDirection, sender, recipients: [recipient], body, sentAt: new Date(startedAt.getTime() + minutesAfterStart * 60_000), folderId, isTracked: true };
}

main()
  .catch((error) => { console.error("[demo-seed] Failed:", error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
