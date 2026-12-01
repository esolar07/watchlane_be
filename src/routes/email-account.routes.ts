import { Router } from "express";
import { authenticate, attachTeamContext } from "../middleware/auth";
import { listEmailAccounts, getEmailAccount, removeEmailAccount } from "../controllers/email-account.controller";

const router = Router();

router.get("/email-accounts", authenticate, attachTeamContext, listEmailAccounts);
router.get("/email-accounts/:accountId", authenticate, attachTeamContext, getEmailAccount);
router.delete("/email-accounts/:accountId", authenticate, removeEmailAccount);

export default router;
