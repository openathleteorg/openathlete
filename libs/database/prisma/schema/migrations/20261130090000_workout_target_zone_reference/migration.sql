-- A ZONE target keeps the type and name of its zone next to the zone id, so a
-- template or copy can find the zone of the same name in another athlete's
-- zones. `target_value` still holds the resolved zone id that readers and
-- watch exports use.
ALTER TABLE "workout_step_target" ADD COLUMN "zone_reference" JSONB;

UPDATE "workout_step_target" t
SET "zone_reference" = jsonb_build_object('type', tz."type", 'name', tz."name")
FROM "training_zone" tz
WHERE t."target_type" = 'ZONE'
  AND tz."training_zone_id" = t."target_value";
