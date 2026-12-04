import { prisma } from "../lib/prisma";
import {
  PlanFeatureKey,
  DecodedFeatures,
  DecodedFeature,
  PLAN_FEATURE_KEYS,
  decodeFeature,
  defaultFeatureValue,
  isLimitFeature,
} from "../config/plan-features";
import { FeatureNotAvailableError, LimitReachedError, PaymentOverdueError, SubscriptionRequiredError, TrialExpiredError } from "../lib/errors";
import { hasTrialExpired } from "../config/trial";
import { hasGracePeriodEnded } from "../config/billing";

export interface PlanIdentity {
  slug: string;
  name: string;
}

export interface Entitlements {
  plan: PlanIdentity | null;
  trialEndsAt: Date | null;
  /** Set while a failed payment is being retried; access ends at this moment. */
  gracePeriodEndsAt: Date | null;
  features: DecodedFeatures;
}

interface CacheEntry {
  expiresAt: number;
  entitlements: Entitlements;
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, CacheEntry>();
// Bumped on every invalidation, so a read that started before a plan change can't cache the old plan after it.
let cacheGeneration = 0;

function cacheGet(workspaceId: string): Entitlements | null {
  const entry = cache.get(workspaceId);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) { cache.delete(workspaceId); return null; }
  return entry.entitlements;
}

function cacheSet(workspaceId: string, entitlements: Entitlements): void {
  const trialEndsAtMs = entitlements.trialEndsAt?.getTime() ?? Infinity;
  const gracePeriodEndsAtMs = entitlements.gracePeriodEndsAt?.getTime() ?? Infinity;
  cache.set(workspaceId, { expiresAt: Math.min(Date.now() + CACHE_TTL_MS, trialEndsAtMs, gracePeriodEndsAtMs), entitlements });
}

export function invalidate(workspaceId: string): void {
  cacheGeneration += 1;
  cache.delete(workspaceId);
}

export async function invalidateForUser(userId: string): Promise<void> {
  const owned = await prisma.workspace.findMany({ where: { ownerUserId: userId }, select: { id: true } });
  cacheGeneration += 1;
  owned.forEach((w) => cache.delete(w.id));
}

export function invalidateAll(): void {
  cacheGeneration += 1;
  cache.clear();
}

function buildFeatures(rows: { key: string; value: string }[]): DecodedFeatures {
  const features: Record<string, unknown> = {};
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  for (const key of PLAN_FEATURE_KEYS) {
    const raw = byKey.get(key);
    features[key] = raw === undefined ? defaultFeatureValue(key) : decodeFeature(key, raw);
  }
  return features as DecodedFeatures;
}

function buildNoPlanFeatures(): DecodedFeatures {
  const features: Record<string, unknown> = {};
  for (const key of PLAN_FEATURE_KEYS) features[key] = isLimitFeature(key) ? 0 : false;
  return features as DecodedFeatures;
}

const PLAN_WITH_FEATURES_SELECT = { slug: true, name: true, features: { select: { key: true, value: true } } } as const;

type PlanWithFeatures = { slug: string; name: string; features: { key: string; value: string }[] };
type BillingOwner = { currentPlan: PlanWithFeatures | null; trialEndsAt: Date | null; subscription: { gracePeriodEndsAt: Date | null } | null };

const BILLING_OWNER_SELECT = { currentPlan: { select: PLAN_WITH_FEATURES_SELECT }, trialEndsAt: true, subscription: { select: { gracePeriodEndsAt: true } } } as const;

function activePlanOf(owner: BillingOwner): PlanWithFeatures | null {
  if (hasTrialExpired(owner.trialEndsAt)) return null;
  if (hasGracePeriodEnded(owner.subscription?.gracePeriodEndsAt ?? null)) return null;
  return owner.currentPlan;
}

function shapeEntitlements(owner: BillingOwner): Entitlements {
  const plan = activePlanOf(owner);
  const billingDates = { trialEndsAt: owner.trialEndsAt, gracePeriodEndsAt: owner.subscription?.gracePeriodEndsAt ?? null };
  if (!plan) return { plan: null, ...billingDates, features: buildNoPlanFeatures() };
  return { plan: { slug: plan.slug, name: plan.name }, ...billingDates, features: buildFeatures(plan.features) };
}

async function loadEntitlements(workspaceId: string): Promise<Entitlements> {
  const ws = await prisma.workspace.findUniqueOrThrow({
    where: { id: workspaceId },
    select: { owner: { select: BILLING_OWNER_SELECT } },
  });
  return shapeEntitlements(ws.owner);
}

async function loadEntitlementsByUser(userId: string): Promise<Entitlements> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: BILLING_OWNER_SELECT,
  });
  return shapeEntitlements(user);
}

export async function getEntitlements(workspaceId: string): Promise<Entitlements> {
  const cached = cacheGet(workspaceId);
  if (cached) return cached;
  const generation = cacheGeneration;
  const entitlements = await loadEntitlements(workspaceId);
  if (generation === cacheGeneration) cacheSet(workspaceId, entitlements);
  return entitlements;
}

export async function getEntitlementsByOrg(teamId: string): Promise<Entitlements> {
  const org = await prisma.team.findUniqueOrThrow({ where: { id: teamId }, select: { workspaceId: true } });
  return getEntitlements(org.workspaceId);
}

export async function getFeature<K extends PlanFeatureKey>(workspaceId: string, key: K): Promise<DecodedFeature<K>> {
  const entitlements = await getEntitlements(workspaceId);
  return entitlements.features[key];
}

export async function hasFeature(workspaceId: string, key: PlanFeatureKey): Promise<boolean> {
  const value = await getFeature(workspaceId, key);
  return value === true;
}

export async function assertFeature(workspaceId: string, key: PlanFeatureKey): Promise<void> {
  enforceFeature(await getEntitlements(workspaceId), key);
}

export async function assertFeatureForTeam(teamId: string, key: PlanFeatureKey): Promise<void> {
  enforceFeature(await getEntitlementsByOrg(teamId), key);
}

export async function assertActivePlan(workspaceId: string): Promise<void> {
  requirePaidPlan(await getEntitlements(workspaceId));
}

export async function assertActivePlanForTeam(teamId: string): Promise<void> {
  const team = await prisma.team.findUnique({ where: { id: teamId }, select: { workspaceId: true } });
  if (team) await assertActivePlan(team.workspaceId);
}

export async function isWorkspaceOnActivePlan(workspaceId: string): Promise<boolean> {
  return (await getEntitlements(workspaceId)).plan !== null;
}

export async function listTeamIdsOnActivePlans(): Promise<string[]> {
  const teams = await prisma.team.findMany({ select: { id: true, workspaceId: true } });
  const onActivePlan = await Promise.all(teams.map((team) => isWorkspaceOnActivePlan(team.workspaceId)));
  return teams.filter((_, index) => onActivePlan[index]).map((team) => team.id);
}

/** Keeps the teams whose workspace has an active plan; throws the billing error when none do. */
export async function filterTeamsOnActivePlan(teamIds: string[]): Promise<string[]> {
  const checked = await Promise.all(teamIds.map(async (teamId) => ({ teamId, entitlements: await getEntitlementsByOrg(teamId) })));
  const active = checked.filter((team) => team.entitlements.plan !== null).map((team) => team.teamId);
  if (active.length === 0 && checked.length > 0) requirePaidPlan(checked[0].entitlements);
  return active;
}

export async function assertWithinLimit(workspaceId: string, key: PlanFeatureKey, currentCount: number): Promise<void> {
  enforceLimit(await getEntitlements(workspaceId), key, currentCount);
}

export async function getEntitlementsByUser(userId: string): Promise<Entitlements> {
  return loadEntitlementsByUser(userId);
}

export async function assertWithinLimitForUser(userId: string, key: PlanFeatureKey, currentCount: number): Promise<void> {
  enforceLimit(await getEntitlementsByUser(userId), key, currentCount);
}

function requirePaidPlan(entitlements: Entitlements): PlanIdentity {
  if (entitlements.plan) return entitlements.plan;
  if (hasGracePeriodEnded(entitlements.gracePeriodEndsAt)) throw new PaymentOverdueError(entitlements.gracePeriodEndsAt!);
  if (entitlements.trialEndsAt) throw new TrialExpiredError(entitlements.trialEndsAt);
  throw new SubscriptionRequiredError();
}

function enforceFeature(entitlements: Entitlements, key: PlanFeatureKey): void {
  const plan = requirePaidPlan(entitlements);
  if (entitlements.features[key] !== true) throw new FeatureNotAvailableError(key, plan.slug);
}

function enforceLimit(entitlements: Entitlements, key: PlanFeatureKey, currentCount: number): void {
  if (!isLimitFeature(key)) throw new Error(`Feature "${key}" is not a limit feature`);
  requirePaidPlan(entitlements);
  const limit = entitlements.features[key] as unknown as number | null;
  if (limit === null) return;
  if (currentCount >= limit) throw new LimitReachedError(key, limit, currentCount);
}
