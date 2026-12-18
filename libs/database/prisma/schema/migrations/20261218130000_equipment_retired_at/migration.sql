-- Retired gear stays with its activities and its distance, but is never
-- attached to new activities again. Null: still in use.
ALTER TABLE "equipment" ADD COLUMN "retired_at" TIMESTAMP(3);
