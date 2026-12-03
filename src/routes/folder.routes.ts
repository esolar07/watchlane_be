import { Router } from "express";
import { authenticate, attachTeamContext } from "../middleware/auth";
import { requireActivePlan } from "../middleware/entitlements";
import { listFolders, setFolderMonitored } from "../controllers/folder.controller";

const router = Router();

router.get("/email-accounts/:accountId/folders", authenticate, attachTeamContext, requireActivePlan, listFolders);
router.patch("/folders/:folderId/monitored", authenticate, attachTeamContext, requireActivePlan, setFolderMonitored);

export default router;
