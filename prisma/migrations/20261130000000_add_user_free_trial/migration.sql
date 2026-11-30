-- 7-day free trial (Starter). Additive only.
-- trialStartedAt is never cleared: it records that the user has used their one trial.
-- trialEndsAt is cleared when a paid plan is assigned.
ALTER TABLE "User" ADD COLUMN "trialStartedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "trialEndsAt" TIMESTAMP(3);
