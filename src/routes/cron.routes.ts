import { Router } from "express";
import { requireCronSecret } from "../middleware/cron";
import { runScheduledMailboxSync, runScheduledWeeklyReports } from "../controllers/cron.controller";

const router = Router();

// Called by an outside scheduler: mailbox sync every 5 minutes, weekly reports every 10.
router.get("/sync-mailboxes", requireCronSecret, runScheduledMailboxSync);
router.get("/weekly-reports", requireCronSecret, runScheduledWeeklyReports);

export default router;
