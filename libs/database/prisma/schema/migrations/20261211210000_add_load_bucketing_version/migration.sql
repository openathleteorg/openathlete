-- Which day a training load entry belongs to changed convention: an activity
-- is now bucketed under the athlete's local day, not its UTC day, so an evening
-- ride in Montreal counts for the day the rider lived rather than the next one.
-- Existing entries keep their UTC day until the backfill service re-buckets
-- them; the version column marks the activities it has visited.
ALTER TABLE "event_activity" ADD COLUMN "load_bucketing_version" INTEGER NOT NULL DEFAULT 0;