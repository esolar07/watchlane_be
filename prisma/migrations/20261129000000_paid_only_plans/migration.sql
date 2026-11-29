-- Paid-only plan model.
-- Non-destructive: no rows deleted, no tables or columns dropped.
-- Plan names, limits and prices are owned by src/jobs/seed-plans.ts (run `npm run seed:plans` after deploy).

-- 1. Display price for the plan catalog. NULL = custom / not publicly priced (Enterprise, legacy).
ALTER TABLE "Plan" ADD COLUMN "monthlyPriceCents" INTEGER;

-- 2. Users without a paid plan have no current plan (billing required).
ALTER TABLE "User" ALTER COLUMN "currentPlanId" DROP NOT NULL;

-- 3. Retire Free: keep the row, its features and every user on it, but hide it from the public catalog.
UPDATE "Plan"
SET "slug"        = 'legacy_free',
    "name"        = 'Free (legacy)',
    "description" = 'Retired free tier. Kept for existing accounts until they choose a paid plan.',
    "isActive"    = false,
    "sortOrder"   = 99,
    "updatedAt"   = CURRENT_TIMESTAMP
WHERE "slug" = 'free';
