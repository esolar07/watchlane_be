import { config } from "../config/env";
import { sendEmail } from "../services/email.service";
import { buildWelcomeEmail } from "../lib/email-templates/welcome";

const TEST_RECIPIENT = { name: "Eddie Solar", address: "esolar07@gmail.com" };

async function main(): Promise<void> {
  const content = buildWelcomeEmail({ firstName: "Eddie" });
  const result = await sendEmail({
    from: { name: config.email.fromName, address: config.email.fromAddress },
    to: [TEST_RECIPIENT],
    ...content,
  });
  console.log("[test-welcome] sent:", result);
}

main().catch((err) => {
  console.error("[test-welcome] failed:", err);
  process.exit(1);
});
