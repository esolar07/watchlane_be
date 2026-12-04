import type { Request, Response, NextFunction } from "express";
import { config } from "../config/env";

/** The scheduler sends CRON_SECRET as a bearer token. Without a configured secret, every call is refused. */
export function requireCronSecret(req: Request, res: Response, next: NextFunction) {
  if (config.cronSecret && req.headers.authorization === `Bearer ${config.cronSecret}`) return next();
  res.status(401).json({ error: "Invalid cron secret" });
}
