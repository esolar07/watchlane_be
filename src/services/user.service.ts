import { prisma } from "../lib/prisma";

export async function findOrCreatePlaceholderUser(email: string): Promise<{ id: string }> {
  const normalized = email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: normalized }, select: { id: true } });
  if (existing) return existing;
  return prisma.user.create({ data: { email: normalized }, select: { id: true } });
}
