-- Links, place and origin of a race; all optional, existing races keep none
ALTER TABLE "event_competition"
  ADD COLUMN "links" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "location_name" TEXT,
  ADD COLUMN "latitude" DOUBLE PRECISION,
  ADD COLUMN "longitude" DOUBLE PRECISION,
  ADD COLUMN "source" TEXT,
  ADD COLUMN "external_id" TEXT;

-- Finds a race already added from the same site
CREATE INDEX "event_competition_source_external_id_idx" ON "event_competition"("source", "external_id");
