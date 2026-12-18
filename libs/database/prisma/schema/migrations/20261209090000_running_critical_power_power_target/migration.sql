-- A share of running critical power is a power: readers ignore it on a PACE
-- target, so a watch export would drop it.
UPDATE "workout_step_target"
SET "target_type" = 'POWER'
WHERE "target_type" = 'PACE'
  AND "metric_type" = 'CRITICAL_POWER_RUNNING';
