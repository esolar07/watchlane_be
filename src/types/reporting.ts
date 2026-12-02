import type { WorkspaceAccessRole } from "./auth";

export type MailboxType = "shared" | "personal";

export interface ReportViewer {
  userId: string;
  workspaceId: string;
  role: WorkspaceAccessRole;
}

export interface ReportMailbox {
  id: string;
  emailAddress: string;
  ownerName: string;
  mailboxType: MailboxType;
  teamId: string;
  teamName: string;
}

export interface ReportingWindow {
  start: Date;
  end: Date;
}

export interface SlaMetrics {
  conversationsReceived: number;
  conversationsResponded: number;
  slaCompliancePercent: number | null;
  metCycles: number;
  breachedCycles: number;
  breachedConversations: number;
  pendingCycles: number;
  ongoingBreaches: number;
  averageFirstResponseSeconds: number | null;
  averageBreachDurationSeconds: number | null;
  reconstructedCycles: number;
}

export type ComparedMetricKey = "conversationsReceived" | "conversationsResponded" | "slaCompliancePercent" | "breachedConversations" | "averageFirstResponseSeconds" | "averageBreachDurationSeconds";

export type MetricChange = Record<ComparedMetricKey, number | null>;

export interface PeriodComparison {
  window: ReportingWindow;
  metrics: SlaMetrics;
  change: MetricChange;
}

export interface LiveMailboxStatus {
  openConversations: number;
  atRiskConversations: number;
  overdueConversations: number;
}

export interface TrendPoint {
  bucketStart: Date;
  metrics: SlaMetrics;
}
