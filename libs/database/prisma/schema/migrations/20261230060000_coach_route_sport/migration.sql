-- The sport of a kept route, now that rides have routes too. Routes kept
-- before stay without one: an uploaded file may be of any sport.
-- AlterTable
ALTER TABLE "coach_route" ADD COLUMN     "sport" "sport_type";
