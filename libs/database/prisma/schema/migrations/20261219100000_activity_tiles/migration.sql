-- The map tiles each activity went through, for the tile explorer. Filled in
-- the background from the streams already stored: nothing to backfill here.

-- CreateTable
CREATE TABLE "activity_tiles" (
    "event_activity_id" INTEGER NOT NULL,
    "tiles" INTEGER[],
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "activity_tiles_pkey" PRIMARY KEY ("event_activity_id")
);

-- CreateIndex
CREATE INDEX "activity_tiles_version_idx" ON "activity_tiles"("version");

-- AddForeignKey
ALTER TABLE "activity_tiles" ADD CONSTRAINT "activity_tiles_event_activity_id_fkey" FOREIGN KEY ("event_activity_id") REFERENCES "event_activity"("event_activity_id") ON DELETE CASCADE ON UPDATE CASCADE;
