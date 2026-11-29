import { config } from "./config/env";
import { app } from "./app";
import { syncAllMailboxes } from "./jobs/sync-mailboxes";
import { schedule } from "node-cron";

app.listen(config.port, () => {
  console.log(`Server is running on port ${config.port}`);
});

schedule("*/5 * * * *", () => {
  syncAllMailboxes().catch((err) =>
    console.error("[cron] Unhandled sync error:", err)
  );
}, {
  timezone: "America/New_York"
});
