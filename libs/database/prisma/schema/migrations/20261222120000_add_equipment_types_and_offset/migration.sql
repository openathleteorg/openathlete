-- AlterEnum (idempotent: an earlier revision of these types may already be
-- applied where this branch was developed — re-running must be a no-op)
DO $$ BEGIN
  ALTER TYPE "equipment_type" ADD VALUE 'CHAIN';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE "equipment_type" ADD VALUE 'CASSETTE';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable (idempotent: column may already exist)
ALTER TABLE "equipment" ADD COLUMN IF NOT EXISTS "distance_offset" DOUBLE PRECISION NOT NULL DEFAULT 0;
