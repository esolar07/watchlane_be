import { Router } from "express";
import { authenticate, attachTeamContext } from "../middleware/auth";
import { requireActivePlan } from "../middleware/entitlements";
import { listEmailAccounts, getEmailAccount, removeEmailAccount } from "../controllers/email-account.controller";

const router = Router();

router.get("/email-accounts", authenticate, attachTeamContext, requireActivePlan, listEmailAccounts);
router.get("/email-accounts/:accountId", authenticate, attachTeamContext, requireActivePlan, getEmailAccount);
router.delete("/email-accounts/:accountId", authenticate, removeEmailAccount);

export default router;
