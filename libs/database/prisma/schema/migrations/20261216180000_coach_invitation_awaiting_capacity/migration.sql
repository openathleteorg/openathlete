-- An athlete who accepted a coach's invitation, or used their link, while
-- the coach had no room left: kept as a request to the coach, accepted on
-- its own once the coach's plan has room
ALTER TABLE "coach_invitation" ADD COLUMN "awaiting_capacity" BOOLEAN NOT NULL DEFAULT false;

-- A first Coach plan now starts with 30 days without a charge, once per
-- account: those who already pay for one have had their first plan
UPDATE "subscription"
SET "coach_trial_used_at" = now(),
    "coach_trial_seen_at" = COALESCE("coach_trial_seen_at", now())
WHERE "plan" IN ('COACH', 'COACH_PRO')
  AND "coach_trial_used_at" IS NULL;
