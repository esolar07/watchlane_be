import { Router } from "express";
import { authenticate, attachTeamContext } from "../middleware/auth";
import { requireActivePlan } from "../middleware/entitlements";
import { listRules, createRule } from "../controllers/rule.controller";

const router = Router();

router.get("/rules", authenticate, attachTeamContext, requireActivePlan, listRules);
router.post("/rules", authenticate, attachTeamContext, requireActivePlan, createRule);

export default router;
