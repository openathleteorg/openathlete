-- How an Organisation is billed, in which currency, and a switch to monthly
-- billing without commitment that waits for the commitment to end.
-- Nullable columns: instant, and the next Stripe event fills them in.
CREATE TYPE "club_plan_billing" AS ENUM ('monthly', 'yearly', 'flexible');

ALTER TABLE "club_subscription"
  ADD COLUMN "billing" "club_plan_billing",
  ADD COLUMN "currency" TEXT,
  ADD COLUMN "flexible_from" TIMESTAMP(3);
