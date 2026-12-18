-- What ties a subscription row to its Google Play purchase: the purchase
-- token (one row per token) and the order of the latest payment. Nullable,
-- without a default: no row is billed by Google Play yet.
ALTER TABLE "subscription" ADD COLUMN "google_purchase_token" TEXT;
ALTER TABLE "subscription" ADD COLUMN "google_order_id" TEXT;

CREATE UNIQUE INDEX "subscription_google_purchase_token_key" ON "subscription"("google_purchase_token");
