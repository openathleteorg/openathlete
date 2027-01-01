-- Garmin's activity summaries count the steps of both feet, and were stored as
-- they came; every other source counts one foot, and Trends doubles it.
-- Activities of the personal Garmin import are read from their FIT file, so
-- they already count one foot. A corrected activity keeps its recorded figures
-- in original_summary; its current cadence is only halved when it still is the
-- recorded one, as a cadence computed again from the stream counts one foot.
UPDATE "event_activity"
SET "average_cadence" = CASE
      WHEN "original_summary" IS NULL
        OR "average_cadence" = ("original_summary"->>'averageCadence')::float8
      THEN round(("average_cadence" / 2)::numeric, 1)::float8
      ELSE "average_cadence"
    END,
    "original_summary" = CASE
      WHEN jsonb_typeof("original_summary"->'averageCadence') = 'number'
      THEN jsonb_set(
        "original_summary",
        '{averageCadence}',
        to_jsonb(round(("original_summary"->>'averageCadence')::numeric / 2, 1))
      )
      ELSE "original_summary"
    END
WHERE "provider" = 'GARMIN'
  AND "external_id" NOT LIKE 'garmin-personal:%'
  AND "sport" IN ('RUNNING', 'TRAIL_RUNNING', 'VIRTUAL_RUN', 'WALK', 'HIKING')
  AND (
    "average_cadence" IS NOT NULL
    OR jsonb_typeof("original_summary"->'averageCadence') = 'number'
  );
