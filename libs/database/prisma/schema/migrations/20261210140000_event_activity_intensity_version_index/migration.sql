-- The intensity backfill looks every ten minutes for the activities left
-- behind, and scanned the whole table for it. Built concurrently so live
-- writes are not blocked; it must stay the only statement of this migration,
-- as CONCURRENTLY cannot run in a transaction.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "event_activity_intensity_version_idx" ON "event_activity"("intensity_version");
