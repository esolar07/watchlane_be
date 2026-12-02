-- CreateEnum
CREATE TYPE "SlaRecordStatus" AS ENUM ('PENDING', 'MET', 'BREACHED', 'EXCLUDED');

-- CreateEnum
CREATE TYPE "ReportScope" AS ENUM ('WORKSPACE', 'MAILBOX');

-- CreateEnum
CREATE TYPE "ReportFrequency" AS ENUM ('WEEKLY');

-- CreateEnum
CREATE TYPE "WeeklyReportStatus" AS ENUM ('GENERATED', 'DELIVERED', 'DELIVERY_FAILED');

-- CreateEnum
CREATE TYPE "ReportDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "SlaRecord" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "emailAccountId" TEXT NOT NULL,
    "openingMessageId" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "slaMinutes" INTEGER NOT NULL,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "firstResponseAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "status" "SlaRecordStatus" NOT NULL DEFAULT 'PENDING',
    "breachedAt" TIMESTAMP(3),
    "breachDurationSeconds" INTEGER,
    "reconstructed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SlaRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportSubscription" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "scopeType" "ReportScope" NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "emailAccountId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "frequency" "ReportFrequency" NOT NULL DEFAULT 'WEEKLY',
    "dayOfWeek" INTEGER NOT NULL DEFAULT 1,
    "deliveryTime" TEXT NOT NULL DEFAULT '08:00',
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportRecipient" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "userId" TEXT,
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeeklyReport" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "scopeType" "ReportScope" NOT NULL,
    "emailAccountId" TEXT,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "timezone" TEXT NOT NULL,
    "generatedAt" TIMESTAMP(3) NOT NULL,
    "metrics" JSONB NOT NULL,
    "status" "WeeklyReportStatus" NOT NULL DEFAULT 'GENERATED',
    "idempotencyKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeeklyReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportDelivery" (
    "id" TEXT NOT NULL,
    "weeklyReportId" TEXT NOT NULL,
    "userId" TEXT,
    "recipientEmail" TEXT NOT NULL,
    "deliveryStatus" "ReportDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "providerMessageId" TEXT,
    "sentAt" TIMESTAMP(3),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SlaRecord_openingMessageId_key" ON "SlaRecord"("openingMessageId");

-- CreateIndex
CREATE INDEX "SlaRecord_teamId_receivedAt_idx" ON "SlaRecord"("teamId", "receivedAt");

-- CreateIndex
CREATE INDEX "SlaRecord_teamId_status_receivedAt_idx" ON "SlaRecord"("teamId", "status", "receivedAt");

-- CreateIndex
CREATE INDEX "SlaRecord_emailAccountId_receivedAt_idx" ON "SlaRecord"("emailAccountId", "receivedAt");

-- CreateIndex
CREATE INDEX "SlaRecord_threadId_receivedAt_idx" ON "SlaRecord"("threadId", "receivedAt");

-- CreateIndex
CREATE INDEX "SlaRecord_status_deadlineAt_idx" ON "SlaRecord"("status", "deadlineAt");

-- CreateIndex
CREATE INDEX "ReportSubscription_enabled_idx" ON "ReportSubscription"("enabled");

-- CreateIndex
CREATE UNIQUE INDEX "ReportSubscription_workspaceId_scopeKey_key" ON "ReportSubscription"("workspaceId", "scopeKey");

-- CreateIndex
CREATE UNIQUE INDEX "ReportRecipient_subscriptionId_email_key" ON "ReportRecipient"("subscriptionId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyReport_idempotencyKey_key" ON "WeeklyReport"("idempotencyKey");

-- CreateIndex
CREATE INDEX "WeeklyReport_workspaceId_periodStart_idx" ON "WeeklyReport"("workspaceId", "periodStart");

-- CreateIndex
CREATE INDEX "WeeklyReport_emailAccountId_periodStart_idx" ON "WeeklyReport"("emailAccountId", "periodStart");

-- CreateIndex
CREATE INDEX "ReportDelivery_weeklyReportId_deliveryStatus_idx" ON "ReportDelivery"("weeklyReportId", "deliveryStatus");

-- CreateIndex
CREATE INDEX "ReportDelivery_deliveryStatus_nextAttemptAt_idx" ON "ReportDelivery"("deliveryStatus", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReportDelivery_weeklyReportId_recipientEmail_key" ON "ReportDelivery"("weeklyReportId", "recipientEmail");

-- AddForeignKey
ALTER TABLE "SlaRecord" ADD CONSTRAINT "SlaRecord_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SlaRecord" ADD CONSTRAINT "SlaRecord_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "Thread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SlaRecord" ADD CONSTRAINT "SlaRecord_emailAccountId_fkey" FOREIGN KEY ("emailAccountId") REFERENCES "EmailAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportSubscription" ADD CONSTRAINT "ReportSubscription_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportSubscription" ADD CONSTRAINT "ReportSubscription_emailAccountId_fkey" FOREIGN KEY ("emailAccountId") REFERENCES "EmailAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportRecipient" ADD CONSTRAINT "ReportRecipient_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "ReportSubscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyReport" ADD CONSTRAINT "WeeklyReport_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyReport" ADD CONSTRAINT "WeeklyReport_emailAccountId_fkey" FOREIGN KEY ("emailAccountId") REFERENCES "EmailAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportDelivery" ADD CONSTRAINT "ReportDelivery_weeklyReportId_fkey" FOREIGN KEY ("weeklyReportId") REFERENCES "WeeklyReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Data: full mailbox reporting (trends + previous-period comparison) for paid tiers above Starter.
INSERT INTO "PlanFeature" ("id", "planId", "key", "value")
SELECT gen_random_uuid()::text, "id", 'mailbox_reporting_full', CASE WHEN "slug" = 'starter' THEN 'false' ELSE 'true' END
FROM "Plan"
WHERE "slug" IN ('starter', 'pro', 'pro_plus', 'enterprise')
ON CONFLICT ("planId", "key") DO NOTHING;
