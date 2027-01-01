-- Fail rather than queue every query behind this one: the foreign key locks
-- event_activity for a moment
SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "activity_file_format" AS ENUM ('FIT', 'GPX', 'TCX');

-- CreateTable
CREATE TABLE "activity_file" (
    "activity_file_id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "format" "activity_file_format" NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "source" "connector_provider",
    "event_activity_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_file_pkey" PRIMARY KEY ("activity_file_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "activity_file_key_key" ON "activity_file"("key");

-- CreateIndex
CREATE UNIQUE INDEX "activity_file_event_activity_id_key" ON "activity_file"("event_activity_id");

-- AddForeignKey
ALTER TABLE "activity_file" ADD CONSTRAINT "activity_file_event_activity_id_fkey" FOREIGN KEY ("event_activity_id") REFERENCES "event_activity"("event_activity_id") ON DELETE CASCADE ON UPDATE CASCADE;
