import { prisma } from "../lib/prisma";
import { listTeamIdsOnActivePlans } from "./entitlements.service";

// Suspended workspaces are skipped; deadlines are absolute, so their records catch up once access returns.
export async function sweepSlaRecords(now: Date = new Date()): Promise<void> {
  const activeTeamIds = await listTeamIdsOnActivePlans();
  await excludeCyclesDismissedBeforeDeadline(now, activeTeamIds);
  await closeBreachesEndedByDismissal(now, activeTeamIds);
  await markOverdueCyclesBreached(now, activeTeamIds);
}

function excludeCyclesDismissedBeforeDeadline(now: Date, teamIds: string[]) {
  return prisma.$executeRaw`
    UPDATE "SlaRecord" AS r SET "status" = 'EXCLUDED', "resolvedAt" = t."dismissedAt", "updatedAt" = ${now}
    FROM "Thread" AS t
    WHERE r."threadId" = t."id" AND r."status" = 'PENDING' AND r."firstResponseAt" IS NULL
      AND t."dismissedAt" IS NOT NULL AND t."dismissedAt" <= r."deadlineAt" AND r."teamId" = ANY(${teamIds})`;
}

function closeBreachesEndedByDismissal(now: Date, teamIds: string[]) {
  return prisma.$executeRaw`
    UPDATE "SlaRecord" AS r SET "status" = 'BREACHED', "breachedAt" = r."deadlineAt", "resolvedAt" = t."dismissedAt",
      "breachDurationSeconds" = ROUND(EXTRACT(EPOCH FROM (t."dismissedAt" - r."deadlineAt")))::int, "updatedAt" = ${now}
    FROM "Thread" AS t
    WHERE r."threadId" = t."id" AND r."status" IN ('PENDING', 'BREACHED') AND r."firstResponseAt" IS NULL
      AND r."resolvedAt" IS NULL AND t."dismissedAt" IS NOT NULL AND t."dismissedAt" > r."deadlineAt" AND r."teamId" = ANY(${teamIds})`;
}

function markOverdueCyclesBreached(now: Date, teamIds: string[]) {
  return prisma.$executeRaw`
    UPDATE "SlaRecord" SET "status" = 'BREACHED', "breachedAt" = "deadlineAt", "updatedAt" = ${now}
    WHERE "status" = 'PENDING' AND "deadlineAt" < ${now} AND "teamId" = ANY(${teamIds})`;
}
