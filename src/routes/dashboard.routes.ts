import { Router } from "express";
import { authenticate, attachTeamContext } from "../middleware/auth";
import { requireActivePlan } from "../middleware/entitlements";
import { getSummary, getCoverageMetrics, triggerSync, getOperational, getPerformance, getAggregate, getTeamDashboardEndpoint } from "../controllers/dashboard.controller";

const router = Router();

router.get("/summary", authenticate, attachTeamContext, requireActivePlan, getSummary);
router.get("/coverage", authenticate, getCoverageMetrics);
router.get("/operational", authenticate, attachTeamContext, requireActivePlan, getOperational);
router.get("/performance", authenticate, attachTeamContext, requireActivePlan, getPerformance);
router.get("/aggregate", authenticate, getAggregate);
router.get("/team", authenticate, attachTeamContext, requireActivePlan, getTeamDashboardEndpoint);
router.post("/sync", authenticate, triggerSync);

export default router;
