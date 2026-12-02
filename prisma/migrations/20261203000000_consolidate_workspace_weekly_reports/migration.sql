-- Only one consolidated weekly report email per workspace is supported.
-- Per-mailbox report subscriptions/snapshots are removed (feature introduced in
-- 20261202000000_add_mailbox_reporting; any rows are pre-release data).
DELETE FROM "WeeklyReport" WHERE "scopeType" = 'MAILBOX';
DELETE FROM "ReportSubscription" WHERE "scopeType" = 'MAILBOX';

-- Workspace timezone becomes the source of truth for weekly reporting.
ALTER TABLE "Workspace" ADD COLUMN "timezone" TEXT NOT NULL DEFAULT 'America/New_York';
UPDATE "Workspace" AS w SET "timezone" = s."timezone"
FROM "ReportSubscription" AS s WHERE s."workspaceId" = w."id" AND s."scopeType" = 'WORKSPACE';

-- Re-key existing snapshots to the new idempotency format (reportType:workspaceId:localMonday).
UPDATE "WeeklyReport" SET "idempotencyKey" = 'WORKSPACE_WEEKLY:' || "workspaceId" || ':' || right("idempotencyKey", 10);

-- CreateEnum
CREATE TYPE "ReportType" AS ENUM ('WORKSPACE_WEEKLY');

-- DropForeignKey
ALTER TABLE "ReportSubscription" DROP CONSTRAINT "ReportSubscription_emailAccountId_fkey";

-- DropForeignKey
ALTER TABLE "WeeklyReport" DROP CONSTRAINT "WeeklyReport_emailAccountId_fkey";

-- DropIndex
DROP INDEX "ReportSubscription_workspaceId_scopeKey_key";

-- DropIndex
DROP INDEX "WeeklyReport_emailAccountId_periodStart_idx";

-- AlterTable
ALTER TABLE "ReportSubscription" DROP COLUMN "emailAccountId",
DROP COLUMN "scopeKey",
DROP COLUMN "scopeType",
DROP COLUMN "timezone",
ADD COLUMN     "reportType" "ReportType" NOT NULL DEFAULT 'WORKSPACE_WEEKLY';

-- AlterTable
ALTER TABLE "WeeklyReport" DROP COLUMN "emailAccountId",
DROP COLUMN "scopeType",
ADD COLUMN     "reportType" "ReportType" NOT NULL DEFAULT 'WORKSPACE_WEEKLY';

-- DropEnum
DROP TYPE "ReportScope";

-- CreateIndex
CREATE UNIQUE INDEX "ReportSubscription_workspaceId_reportType_key" ON "ReportSubscription"("workspaceId", "reportType");

