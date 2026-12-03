import { Router } from "express";
import { authenticate, attachReportingWorkspaceContext } from "../middleware/auth";
import { requireActivePlan } from "../middleware/entitlements";
import {
  listMailboxReports,
  getMailboxReport,
  getWorkspaceWeeklyReport,
  listWeeklyReportSnapshotsEndpoint,
  getWeeklyReportSnapshotEndpoint,
  retryWeeklyReportDeliveries,
  getReportSettingsEndpoint,
  updateReportSettingsEndpoint,
} from "../controllers/report.controller";

const router = Router();

router.use(authenticate, attachReportingWorkspaceContext, requireActivePlan);
router.get("/mailboxes", listMailboxReports);
router.get("/mailboxes/:mailboxId", getMailboxReport);
router.get("/weekly", getWorkspaceWeeklyReport);
router.get("/weekly/snapshots", listWeeklyReportSnapshotsEndpoint);
router.get("/weekly/:reportId", getWeeklyReportSnapshotEndpoint);
router.post("/weekly/:reportId/deliveries/retry", retryWeeklyReportDeliveries);
router.get("/settings", getReportSettingsEndpoint);
router.put("/settings", updateReportSettingsEndpoint);

export default router;
