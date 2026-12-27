-- CreateTable (idempotent: an earlier revision of this pivot may already be
-- applied where this branch was developed — re-running must be a no-op)
CREATE TABLE IF NOT EXISTS "event_activity_equipment" (
    "event_activity_equipment_id" SERIAL NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "event_activity_id" INTEGER NOT NULL,
    "equipment_id" INTEGER NOT NULL,

    CONSTRAINT "event_activity_equipment_pkey" PRIMARY KEY ("event_activity_equipment_id")
);

-- CreateIndex (idempotent)
CREATE INDEX IF NOT EXISTS "event_activity_equipment_equipment_id_idx" ON "event_activity_equipment"("equipment_id");

CREATE UNIQUE INDEX IF NOT EXISTS "event_activity_equipment_event_activity_id_equipment_id_key" ON "event_activity_equipment"("event_activity_id", "equipment_id");

-- AddForeignKey (constraints have no IF NOT EXISTS -> DO block)
DO $$ BEGIN
  ALTER TABLE "event_activity_equipment" ADD CONSTRAINT "event_activity_equipment_event_activity_id_fkey" FOREIGN KEY ("event_activity_id") REFERENCES "event_activity"("event_activity_id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "event_activity_equipment" ADD CONSTRAINT "event_activity_equipment_equipment_id_fkey" FOREIGN KEY ("equipment_id") REFERENCES "equipment"("equipment_id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- DataMigration (idempotent: ON CONFLICT DO NOTHING + unique index)
-- Copy the legacy single-equipment assignments into the new table so that
-- activities keep every equipment they already carried after the upgrade.
--
-- Rolling deploy (#336 minor): this INSERT runs once, at migrate time, before
-- the new code is live. Activities written with the legacy equipment_id column
-- during the rollout window are NOT captured — re-run this statement after the
-- deploy completes. It is idempotent (ON CONFLICT DO NOTHING against the unique
-- index), so rows already copied are skipped and a re-run is always safe.
INSERT INTO "event_activity_equipment" ("event_activity_id", "equipment_id")
SELECT "event_activity_id", "equipment_id"
FROM "event_activity"
WHERE "equipment_id" IS NOT NULL
ON CONFLICT DO NOTHING;
