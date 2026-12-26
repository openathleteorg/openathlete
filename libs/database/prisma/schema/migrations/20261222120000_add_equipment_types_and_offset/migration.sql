-- AlterEnum (idempotent: an earlier revision of these types may already be
-- applied where this branch was developed — re-running must be a no-op)
ALTER TYPE "equipment_type" ADD VALUE IF NOT EXISTS 'CHAIN';
ALTER TYPE "equipment_type" ADD VALUE IF NOT EXISTS 'CASSETTE';

-- AlterTable (idempotent: column may already exist)
ALTER TABLE "equipment" ADD COLUMN IF NOT EXISTS "distance_offset" DOUBLE PRECISION NOT NULL DEFAULT 0;
