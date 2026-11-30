import type { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { ValidationError } from "../lib/errors";
import { hasTrialExpired } from "../config/trial";

interface UpdateMeBody {
  name?: string;
}

const ME_SELECT = {
  id: true,
  email: true,
  name: true,
  trialEndsAt: true,
  currentPlan: { select: { slug: true, name: true } },
} as const;

type MeRow = { id: string; email: string; name: string | null; trialEndsAt: Date | null; currentPlan: { slug: string; name: string } | null };

function shapeMe(user: MeRow) {
  const trialExpired = hasTrialExpired(user.trialEndsAt);
  return { ...user, currentPlan: trialExpired ? null : user.currentPlan, trialExpired };
}

function loadMe(userId: string): Promise<MeRow> {
  return prisma.user.findUniqueOrThrow({ where: { id: userId }, select: ME_SELECT });
}

export async function getMe(req: Request, res: Response) {
  res.json(shapeMe(await loadMe(req.user!.userId)));
}

export async function updateMe(req: Request<{}, {}, UpdateMeBody>, res: Response) {
  const name = req.body?.name?.trim();
  if (!name) throw new ValidationError("name is required");
  const user = await prisma.user.update({ where: { id: req.user!.userId }, data: { name }, select: ME_SELECT });
  res.json(shapeMe(user));
}
