import { config } from "./config/env";
import { app } from "./app";
import { syncAllMailboxes } from "./jobs/sync-mailboxes";
import { schedule } from "node-cron";
import { sweepSlaRecords } from "./services/sla-record-sweep.service";
import { runWeeklyReportCycle } from "./jobs/weekly-reports";

app.listen(config.port, () => {
  console.log(`Server is running on port ${config.port}`);
});

schedule("*/5 * * * *", () => {
  syncAllMailboxes()
    .then(() => sweepSlaRecords())
    .catch((err) => console.error("[cron] Unhandled sync error:", err));
}, {
  timezone: "America/New_York"
});

schedule("*/10 * * * *", () => {
  runWeeklyReportCycle().catch((err) =>
    console.error("[cron] Unhandled weekly report error:", err)
  );
}, {
  timezone: "UTC"
});
