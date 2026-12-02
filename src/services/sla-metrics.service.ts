import { prisma } from "../lib/prisma";
import { Prisma } from "../generated/prisma/client";
import type { ComparedMetricKey, MetricChange, ReportingWindow, SlaMetrics, TrendPoint } from "../types/reporting";

export type TrendGranularity = "day" | "week";

interface MetricCountsRow {
  conversationsReceived: number;
  conversationsResponded: number;
  metCycles: number;
  breachedCycles: number;
  breachedConversations: number;
  pendingCycles: number;
  ongoingBreaches: number;
  averageFirstResponseSeconds: number | null;
  averageBreachDurationSeconds: number | null;
  reconstructedCycles: number;
}

const COMPARED_METRIC_KEYS: ComparedMetricKey[] = ["conversationsReceived", "conversationsResponded", "slaCompliancePercent", "breachedConversations", "averageFirstResponseSeconds", "averageBreachDurationSeconds"];

const METRIC_COLUMNS = Prisma.sql`
  COUNT(DISTINCT "threadId") FILTER (WHERE "status" <> 'EXCLUDED')::int AS "conversationsReceived",
  COUNT(DISTINCT "threadId") FILTER (WHERE "status" <> 'EXCLUDED' AND "firstResponseAt" IS NOT NULL)::int AS "conversationsResponded",
  COUNT(*) FILTER (WHERE "status" = 'MET')::int AS "metCycles",
  COUNT(*) FILTER (WHERE "status" = 'BREACHED')::int AS "breachedCycles",
  COUNT(DISTINCT "threadId") FILTER (WHERE "status" = 'BREACHED')::int AS "breachedConversations",
  COUNT(*) FILTER (WHERE "status" = 'PENDING')::int AS "pendingCycles",
  COUNT(*) FILTER (WHERE "status" = 'BREACHED' AND "resolvedAt" IS NULL)::int AS "ongoingBreaches",
  AVG(EXTRACT(EPOCH FROM ("firstResponseAt" - "receivedAt"))) FILTER (WHERE "status" <> 'EXCLUDED' AND "firstResponseAt" IS NOT NULL)::float8 AS "averageFirstResponseSeconds",
  AVG("breachDurationSeconds") FILTER (WHERE "status" = 'BREACHED' AND "breachDurationSeconds" IS NOT NULL)::float8 AS "averageBreachDurationSeconds",
  COUNT(*) FILTER (WHERE "reconstructed")::int AS "reconstructedCycles"`;

function cohortFilter(mailboxIds: string[], window: ReportingWindow, folderId?: string): Prisma.Sql {
  const inWindow = Prisma.sql`"emailAccountId" IN (${Prisma.join(mailboxIds)}) AND "receivedAt" >= ${window.start} AND "receivedAt" < ${window.end}`;
  if (!folderId) return inWindow;
  return Prisma.sql`${inWindow} AND "threadId" IN (SELECT "id" FROM "Thread" WHERE ${folderId} = ANY("folderIds"))`;
}

export async function querySlaMetricsTotal(mailboxIds: string[], window: ReportingWindow, folderId?: string): Promise<SlaMetrics> {
  if (mailboxIds.length === 0) return emptySlaMetrics();
  const rows = await prisma.$queryRaw<MetricCountsRow[]>`SELECT ${METRIC_COLUMNS} FROM "SlaRecord" WHERE ${cohortFilter(mailboxIds, window, folderId)}`;
  return toSlaMetrics(rows[0]);
}

export async function querySlaMetricsByMailbox(mailboxIds: string[], window: ReportingWindow): Promise<Map<string, SlaMetrics>> {
  if (mailboxIds.length === 0) return new Map();
  const rows = await prisma.$queryRaw<(MetricCountsRow & { emailAccountId: string })[]>`
    SELECT "emailAccountId", ${METRIC_COLUMNS} FROM "SlaRecord" WHERE ${cohortFilter(mailboxIds, window)} GROUP BY "emailAccountId"`;
  return new Map(rows.map((row) => [row.emailAccountId, toSlaMetrics(row)]));
}

export async function querySlaMetricsTrend(mailboxIds: string[], window: ReportingWindow, granularity: TrendGranularity, folderId?: string): Promise<TrendPoint[]> {
  if (mailboxIds.length === 0) return [];
  const rows = await prisma.$queryRaw<(MetricCountsRow & { bucketStart: Date })[]>`
    SELECT date_trunc(${granularity}, "receivedAt") AS "bucketStart", ${METRIC_COLUMNS} FROM "SlaRecord" WHERE ${cohortFilter(mailboxIds, window, folderId)} GROUP BY 1 ORDER BY 1`;
  return rows.map((row) => ({ bucketStart: row.bucketStart, metrics: toSlaMetrics(row) }));
}

function roundOrNull(value: number | null): number | null {
  return value === null ? null : Math.round(value);
}

export function computeCompliancePercent(metCycles: number, breachedCycles: number): number | null {
  const completedCycles = metCycles + breachedCycles;
  return completedCycles === 0 ? null : Math.round((metCycles / completedCycles) * 10000) / 100;
}

function toSlaMetrics(row: MetricCountsRow): SlaMetrics {
  const averages = { averageFirstResponseSeconds: roundOrNull(row.averageFirstResponseSeconds), averageBreachDurationSeconds: roundOrNull(row.averageBreachDurationSeconds) };
  return { ...row, ...averages, slaCompliancePercent: computeCompliancePercent(row.metCycles, row.breachedCycles) };
}

export function emptySlaMetrics(): SlaMetrics {
  const counts = { conversationsReceived: 0, conversationsResponded: 0, metCycles: 0, breachedCycles: 0, breachedConversations: 0, pendingCycles: 0, ongoingBreaches: 0, reconstructedCycles: 0 };
  return { ...counts, slaCompliancePercent: null, averageFirstResponseSeconds: null, averageBreachDurationSeconds: null };
}

export function diffSlaMetrics(current: SlaMetrics, previous: SlaMetrics): MetricChange {
  const entries = COMPARED_METRIC_KEYS.map((key) => [key, differenceOrNull(current[key], previous[key])]);
  return Object.fromEntries(entries) as MetricChange;
}

function differenceOrNull(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null) return null;
  return Math.round((current - previous) * 100) / 100;
}
