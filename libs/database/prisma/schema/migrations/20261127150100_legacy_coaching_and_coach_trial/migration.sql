-- Supporter stops giving unlimited coached athletes and the coach tools,
-- which Coach and Coach Pro now sell. Nobody loses a right they had:
-- legacy_coaching keeps both for every Supporter whose rights run today.
-- The Coach trial has its end, the day it was used (once per account), and
-- the day the coach was told of a trial that started on its own.
ALTER TABLE "subscription" ADD COLUMN "legacy_coaching" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "coach_trial_ends_at" TIMESTAMP(3),
ADD COLUMN "coach_trial_used_at" TIMESTAMP(3),
ADD COLUMN "coach_trial_seen_at" TIMESTAMP(3);

-- Every Supporter with rights today, whoever bills them (Stripe, a store, a
-- one-time payment) and those granted by hand. A subscription whose payment
-- is late keeps it too, should it recover. Idempotent: it only ever sets.
UPDATE "subscription"
SET "legacy_coaching" = true
WHERE "plan" = 'SUPPORTER'
  AND NOT "legacy_coaching"
  AND "status" IN ('active', 'trialing', 'past_due')
  -- A store's subscription and a one-time payment end with their period
  AND (
    ("provider" IS DISTINCT FROM 'apple' AND "provider" IS DISTINCT FROM 'google'
      AND "billing_interval" IS DISTINCT FROM 'once')
    OR "current_period_end" > CURRENT_TIMESTAMP
  );
