-- The Sparks riding earned in a day, to hold a day to its cap: existing
-- days start at 0, as if nothing had been earned yet
ALTER TABLE "world_ride_day" ADD COLUMN "sparks" INTEGER NOT NULL DEFAULT 0;
