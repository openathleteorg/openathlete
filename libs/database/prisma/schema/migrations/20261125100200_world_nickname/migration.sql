-- The name a rider shows to the others in World, when they would rather
-- not show their first name: nullable, nothing to backfill
ALTER TABLE "world_wallet" ADD COLUMN "nickname" VARCHAR(20);
