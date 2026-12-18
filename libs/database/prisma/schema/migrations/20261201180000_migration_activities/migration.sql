-- Recorded activities brought by an import (Strava and Garmin archives,
-- activity files of other exports), so that undoing the import removes them
ALTER TYPE "migration_item_kind" ADD VALUE 'ACTIVITY';
