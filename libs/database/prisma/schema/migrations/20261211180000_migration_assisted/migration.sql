-- AlterEnum
ALTER TYPE "migration_source" ADD VALUE 'OTHER';

-- AlterTable
ALTER TABLE "migration_import" ADD COLUMN "assisted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "note" TEXT,
ADD COLUMN "review_since" TIMESTAMP(3);

-- Imports already waiting for a maintainer get their "ready" email too
UPDATE "migration_import" SET "review_since" = "updated_at" WHERE "status" = 'NEEDS_REVIEW';
