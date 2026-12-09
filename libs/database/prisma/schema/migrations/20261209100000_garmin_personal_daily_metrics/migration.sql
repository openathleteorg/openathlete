-- AlterTable
ALTER TABLE "garmin_personal_connection" ADD COLUMN     "metrics" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "garmin_personal_metric_day" (
    "id" SERIAL NOT NULL,
    "connection_id" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "batch_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "error" TEXT,
    "result" JSONB,
    "queued_at" TIMESTAMP(3) NOT NULL,
    "lease_id" TEXT,
    "lease_until" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "garmin_personal_metric_day_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "garmin_personal_metric_day_connection_id_batch_id_idx" ON "garmin_personal_metric_day"("connection_id", "batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "garmin_personal_metric_day_connection_id_date_key" ON "garmin_personal_metric_day"("connection_id", "date");

-- AddForeignKey
ALTER TABLE "garmin_personal_metric_day" ADD CONSTRAINT "garmin_personal_metric_day_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "garmin_personal_connection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
