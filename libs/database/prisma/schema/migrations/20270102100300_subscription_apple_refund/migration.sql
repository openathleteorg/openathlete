-- AlterTable
ALTER TABLE "subscription" ADD COLUMN     "apple_refunded_purchase_at" TIMESTAMP(3);

-- App Store subscriptions already refunded: only a refund ends one before the
-- period it paid for
UPDATE "subscription"
SET "apple_refunded_purchase_at" = "current_period_start"
WHERE "provider" = 'apple'
  AND "status" = 'canceled'
  AND "current_period_end" > NOW();
