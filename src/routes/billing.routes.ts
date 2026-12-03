import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { getSubscription, openCustomerPortal, startCheckout } from "../controllers/billing.controller";

// Billing stays reachable while a workspace is locked, so these routes never require an active plan.
const router = Router();

router.post("/checkout", authenticate, startCheckout);
router.post("/portal", authenticate, openCustomerPortal);
router.get("/subscription", authenticate, getSubscription);

export default router;
