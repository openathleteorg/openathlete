-- AlterTable
ALTER TABLE "event_training" ADD COLUMN "done_at" TIMESTAMP(3),
ADD COLUMN "done_duration" INTEGER,
ADD COLUMN "done_note" TEXT,
ADD COLUMN "done_rpe" DOUBLE PRECISION;
