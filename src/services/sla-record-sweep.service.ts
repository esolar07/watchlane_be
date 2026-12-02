import { prisma } from "../lib/prisma";

export async function sweepSlaRecords(now: Date = new Date()): Promise<void> {
  await excludeCyclesDismissedBeforeDeadline(now);
  await closeBreachesEndedByDismissal(now);
  await markOverdueCyclesBreached(now);
}

function excludeCyclesDismissedBeforeDeadline(now: Date) {
  return prisma.$executeRaw`
    UPDATE "SlaRecord" AS r SET "status" = 'EXCLUDED', "resolvedAt" = t."dismissedAt", "updatedAt" = ${now}
    FROM "Thread" AS t
    WHERE r."threadId" = t."id" AND r."status" = 'PENDING' AND r."firstResponseAt" IS NULL
      AND t."dismissedAt" IS NOT NULL AND t."dismissedAt" <= r."deadlineAt"`;
}

function closeBreachesEndedByDismissal(now: Date) {
  return prisma.$executeRaw`
    UPDATE "SlaRecord" AS r SET "status" = 'BREACHED', "breachedAt" = r."deadlineAt", "resolvedAt" = t."dismissedAt",
      "breachDurationSeconds" = ROUND(EXTRACT(EPOCH FROM (t."dismissedAt" - r."deadlineAt")))::int, "updatedAt" = ${now}
    FROM "Thread" AS t
    WHERE r."threadId" = t."id" AND r."status" IN ('PENDING', 'BREACHED') AND r."firstResponseAt" IS NULL
      AND r."resolvedAt" IS NULL AND t."dismissedAt" IS NOT NULL AND t."dismissedAt" > r."deadlineAt"`;
}

function markOverdueCyclesBreached(now: Date) {
  return prisma.$executeRaw`
    UPDATE "SlaRecord" SET "status" = 'BREACHED', "breachedAt" = "deadlineAt", "updatedAt" = ${now}
    WHERE "status" = 'PENDING' AND "deadlineAt" < ${now}`;
}
