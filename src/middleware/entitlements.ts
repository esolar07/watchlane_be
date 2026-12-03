import type { Request, Response, NextFunction } from "express";
import { PlanFeatureKey } from "../config/plan-features";
import { assertActivePlan, assertActivePlanForTeam, assertFeature } from "../services/entitlements.service";
import { config } from "../config/env";
import { NotAuthorizedError } from "../lib/errors";

export function requireFeature(key: PlanFeatureKey) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const workspaceId = req.workspace?.workspaceId ?? req.team?.workspaceId;
    if (!workspaceId) return next(new NotAuthorizedError("Workspace context required"));
    try { await assertFeature(workspaceId, key); next(); } catch (err) { next(err); }
  };
}

/** Locks workspace functionality when the workspace owner has no valid plan (trial ended, no subscription, payment overdue). */
export async function requireActivePlan(req: Request, _res: Response, next: NextFunction) {
  const workspaceId = req.team?.workspaceId ?? req.workspace?.workspaceId;
  if (!workspaceId) return next(new NotAuthorizedError("Workspace context required"));
  try { await assertActivePlan(workspaceId); next(); } catch (err) { next(err); }
}

/** Same lock for routes that address a team by URL parameter instead of team context. */
export function requireActivePlanForTeam(teamIdParam: string) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try { await assertActivePlanForTeam(String(req.params[teamIdParam])); next(); } catch (err) { next(err); }
  };
}

export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction) {
  const email = req.user?.email?.toLowerCase();
  if (!email || !config.adminEmails.includes(email)) return next(new NotAuthorizedError("Super admin access required"));
  next();
}
