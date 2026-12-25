-- The map tiles each activity went through, for the tile explorer, and its
-- simplified line, for the heatmap. Filled from the streams already stored
-- when an athlete's maps are first opened: nothing to backfill here.

-- CreateTable
CREATE TABLE "activity_tiles" (
    "event_activity_id" INTEGER NOT NULL,
    "tiles" INTEGER[],
    "track" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "activity_tiles_pkey" PRIMARY KEY ("event_activity_id")
);

-- CreateIndex
CREATE INDEX "activity_tiles_version_idx" ON "activity_tiles"("version");

-- AddForeignKey
ALTER TABLE "activity_tiles" ADD CONSTRAINT "activity_tiles_event_activity_id_fkey" FOREIGN KEY ("event_activity_id") REFERENCES "event_activity"("event_activity_id") ON DELETE CASCADE ON UPDATE CASCADE;
