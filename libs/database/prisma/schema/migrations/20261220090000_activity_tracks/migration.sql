-- The simplified line of each activity, for the heatmap. Filled in the
-- background from the streams already stored (TILES_VERSION 2): nothing to
-- backfill here.

-- AlterTable
ALTER TABLE "activity_tiles" ADD COLUMN "track" TEXT;
