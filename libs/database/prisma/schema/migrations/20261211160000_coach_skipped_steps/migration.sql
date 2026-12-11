-- Steps of the getting-started list a coach skipped; empty for everyone
ALTER TABLE "user" ADD COLUMN "coach_skipped_steps" TEXT[] DEFAULT ARRAY[]::TEXT[];
