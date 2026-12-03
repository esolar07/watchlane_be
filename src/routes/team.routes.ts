import { Router } from "express";
import { authenticate, attachWorkspaceContext } from "../middleware/auth";
import { requireActivePlanForTeam } from "../middleware/entitlements";
import { listTeams, createTeam, getTeam, updateTeam } from "../controllers/team.controller";
import { listTeamMembers, addTeamMember, updateTeamMember, removeTeamMember } from "../controllers/team-member.controller";
import mailboxInviteRoutes from "./mailbox-invite.routes";

const router = Router();

router.get("/", authenticate, listTeams);
router.post("/", authenticate, attachWorkspaceContext, createTeam);
const requireTeamPlan = requireActivePlanForTeam("id");
const requireMemberTeamPlan = requireActivePlanForTeam("teamId");

router.get("/:id", authenticate, requireTeamPlan, getTeam);
router.put("/:id", authenticate, requireTeamPlan, updateTeam);

router.get("/:teamId/members", authenticate, requireMemberTeamPlan, listTeamMembers);
router.post("/:teamId/members", authenticate, requireMemberTeamPlan, addTeamMember);
router.patch("/:teamId/members/:memberId", authenticate, requireMemberTeamPlan, updateTeamMember);
router.delete("/:teamId/members/:memberId", authenticate, requireMemberTeamPlan, removeTeamMember);

router.use("/:teamId/mailbox-invites", authenticate, requireMemberTeamPlan, mailboxInviteRoutes);

export default router;
