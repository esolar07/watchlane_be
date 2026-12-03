import { Router } from "express";
import { authenticate, attachTeamContext, requireRole } from "../middleware/auth";
import { requireActivePlan } from "../middleware/entitlements";
import {
  getAuthUrls,
  googleCallback,
  microsoftCallback,
  getMailboxConnectUrl,
  logout,
  me,
  devSeed,
} from "../controllers/auth.controller";

const router = Router();

router.get("/urls", getAuthUrls);
router.get("/google/callback", googleCallback);
router.get("/microsoft/callback", microsoftCallback);
router.post("/logout", logout);

router.get("/me", authenticate, me);

router.get(
  "/microsoft/connect-url",
  authenticate,
  attachTeamContext,
  requireRole("OWNER", "ADMIN", "MEMBER"),
  requireActivePlan,
  getMailboxConnectUrl
);

if (process.env.NODE_ENV !== "production") {
  router.post("/dev-seed", devSeed);
}

export default router;
