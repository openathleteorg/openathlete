-- Garmin FIT session messages include per-activity hydration/nutrition totals
-- (field 177 = kcal consumed, 178 = sweat loss ml, 179 = fluids ingested ml)
-- that the primary FIT decode strips because they are Garmin-proprietary
-- (includeUnknownData: false). A targeted second pass (includeUnknownData: true)
-- preserves them; these nullable summary columns store the totals so
-- hydration/nutrition is queryable alongside kilojoules/rpe.
ALTER TABLE "event_activity" ADD COLUMN "calories_consumed" DOUBLE PRECISION;
ALTER TABLE "event_activity" ADD COLUMN "sweat_lost_ml" DOUBLE PRECISION;
ALTER TABLE "event_activity" ADD COLUMN "fluids_ingested_ml" DOUBLE PRECISION;
