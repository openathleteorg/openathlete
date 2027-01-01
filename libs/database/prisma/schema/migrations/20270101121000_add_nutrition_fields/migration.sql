-- Garmin FIT session messages include per-activity hydration/nutrition totals
-- (field 177 = kcal consumed, 178 = sweat loss ml, 179 = fluids ingested ml)
-- that the FIT profile does not name. These nullable columns store the totals
-- so hydration/nutrition is queryable alongside kilojoules/rpe.
ALTER TABLE "event_activity" ADD COLUMN IF NOT EXISTS "calories_consumed" DOUBLE PRECISION;
ALTER TABLE "event_activity" ADD COLUMN IF NOT EXISTS "sweat_lost_ml" DOUBLE PRECISION;
ALTER TABLE "event_activity" ADD COLUMN IF NOT EXISTS "fluids_ingested_ml" DOUBLE PRECISION;
