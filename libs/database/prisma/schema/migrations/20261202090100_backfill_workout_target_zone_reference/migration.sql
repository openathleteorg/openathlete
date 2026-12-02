-- Prisma runs a migration file as one transaction: kept apart from the ADD
-- COLUMN so its ACCESS EXCLUSIVE lock is released before this scan of every
-- target.
UPDATE "workout_step_target" t
SET "zone_reference" = jsonb_build_object('type', tz."type", 'name', tz."name")
FROM "training_zone" tz
WHERE t."target_type" = 'ZONE'
  AND tz."training_zone_id" = t."target_value";
