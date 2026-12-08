-- What a Stripe subscription costs while a promotion code applies, and
-- until when. Nullable columns, no default: no table rewrite.
ALTER TABLE "subscription" ADD COLUMN "discount_amount_cents" INTEGER;
ALTER TABLE "subscription" ADD COLUMN "discount_ends_at" TIMESTAMP(3);
