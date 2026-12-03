import { Router } from "express";
import { authenticate, attachWorkspaceContext } from "../middleware/auth";
import { requireActivePlan } from "../middleware/entitlements";
import {
  listMyWorkspaces,
  getWorkspace,
  createWorkspace,
  updateWorkspace,
  listWorkspaceMembers,
  addWorkspaceMember,
  updateWorkspaceMember,
  removeWorkspaceMember,
} from "../controllers/workspace.controller";

const router = Router();

router.get("/workspaces", authenticate, listMyWorkspaces);
router.post("/workspaces", authenticate, createWorkspace);
router.get("/workspaces/current", authenticate, attachWorkspaceContext, getWorkspace);
router.patch("/workspaces/current", authenticate, attachWorkspaceContext, requireActivePlan, updateWorkspace);
router.get("/workspaces/current/members", authenticate, attachWorkspaceContext, requireActivePlan, listWorkspaceMembers);
router.post("/workspaces/current/members", authenticate, attachWorkspaceContext, requireActivePlan, addWorkspaceMember);
router.patch("/workspaces/current/members/:memberId", authenticate, attachWorkspaceContext, requireActivePlan, updateWorkspaceMember);
router.delete("/workspaces/current/members/:memberId", authenticate, attachWorkspaceContext, requireActivePlan, removeWorkspaceMember);

export default router;
