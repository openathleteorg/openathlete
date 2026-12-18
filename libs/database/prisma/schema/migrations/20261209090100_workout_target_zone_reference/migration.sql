-- A ZONE target keeps the type and name of its zone next to the zone id, so a
-- template or copy can find the zone of the same name in another athlete's
-- zones. `target_value` still holds the resolved zone id that readers and
-- watch exports use.
ALTER TABLE "workout_step_target" ADD COLUMN "zone_reference" JSONB;
