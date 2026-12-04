import { config } from "./config/env";
import { app } from "./app";
import { runMailboxSyncCycle } from "./jobs/sync-mailboxes";
import { schedule } from "node-cron";
import { runWeeklyReportCycle } from "./jobs/weekly-reports";

app.listen(config.port, () => {
  console.log(`Server is running on port ${config.port}`);
});

// On Vercel, an outside scheduler calls /api/cron/* instead: the process doesn't stay running between requests.
if (!process.env.VERCEL) scheduleBackgroundJobs();

function scheduleBackgroundJobs(): void {
  schedule("*/5 * * * *", () => {
    runMailboxSyncCycle().catch((err) => console.error("[cron] Unhandled sync error:", err));
  }, { timezone: "America/New_York" });
  schedule("*/10 * * * *", () => {
    runWeeklyReportCycle().catch((err) => console.error("[cron] Unhandled weekly report error:", err));
  }, { timezone: "UTC" });
}
