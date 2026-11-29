import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { requireSuperAdmin } from "../middleware/entitlements";
import { listPublicPlans, listAdminPlans, createPlan, updatePlan, deletePlan, upsertPlanFeatures, assignUserPlan } from "../controllers/plan.controller";

const router = Router();

router.get("/plans", listPublicPlans);

const admin = Router();
admin.use(authenticate, requireSuperAdmin);
admin.get("/plans", listAdminPlans);
admin.post("/plans", createPlan);
admin.patch("/plans/:id", updatePlan);
admin.delete("/plans/:id", deletePlan);
admin.put("/plans/:id/features", upsertPlanFeatures);
admin.put("/users/:userId/plan", assignUserPlan);
router.use("/admin", admin);

export default router;
