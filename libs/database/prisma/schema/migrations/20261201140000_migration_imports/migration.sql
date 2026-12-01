-- Imports from other platforms (TrainingPeaks, intervals.icu, workout
-- files...): the uploads and what each import created, so that an import
-- can be undone and run again without duplicates. New tables only.
-- CreateEnum
CREATE TYPE "migration_source" AS ENUM ('TRAININGPEAKS', 'INTERVALS_ICU', 'NOLIO', 'GARMIN', 'STRAVA', 'FILES');

-- CreateEnum
CREATE TYPE "migration_status" AS ENUM ('PENDING', 'ANALYZING', 'READY', 'IMPORTING', 'DONE', 'NEEDS_REVIEW', 'FAILED', 'UNDONE');

-- CreateEnum
CREATE TYPE "migration_item_kind" AS ENUM ('EVENT', 'TEMPLATE', 'TEMPLATE_FOLDER', 'METRIC');

-- CreateTable
CREATE TABLE "migration_import" (
    "migration_import_id" SERIAL NOT NULL,
    "source" "migration_source" NOT NULL,
    "status" "migration_status" NOT NULL DEFAULT 'PENDING',
    "files" JSONB NOT NULL DEFAULT '[]',
    "bytes" INTEGER NOT NULL DEFAULT 0,
    "files_expire_at" TIMESTAMP(3),
    "preview" JSONB,
    "report" JSONB,
    "credentials" TEXT,
    "error" TEXT,
    "user_id" INTEGER NOT NULL,
    "athlete_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "migration_import_pkey" PRIMARY KEY ("migration_import_id")
);

-- CreateTable
CREATE TABLE "migration_item" (
    "migration_item_id" SERIAL NOT NULL,
    "kind" "migration_item_kind" NOT NULL,
    "scope" TEXT NOT NULL,
    "source" "migration_source" NOT NULL,
    "external_id" TEXT NOT NULL,
    "migration_import_id" INTEGER NOT NULL,
    "event_id" INTEGER,
    "athlete_metric_id" INTEGER,
    "event_template_folder_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "migration_item_pkey" PRIMARY KEY ("migration_item_id")
);

-- CreateIndex
CREATE INDEX "migration_import_user_id_idx" ON "migration_import"("user_id");

-- CreateIndex
CREATE INDEX "migration_import_athlete_id_idx" ON "migration_import"("athlete_id");

-- CreateIndex
CREATE INDEX "migration_import_status_idx" ON "migration_import"("status");

-- CreateIndex
CREATE INDEX "migration_item_migration_import_id_idx" ON "migration_item"("migration_import_id");

-- CreateIndex
CREATE INDEX "migration_item_event_id_idx" ON "migration_item"("event_id");

-- CreateIndex
CREATE INDEX "migration_item_athlete_metric_id_idx" ON "migration_item"("athlete_metric_id");

-- CreateIndex
CREATE INDEX "migration_item_event_template_folder_id_idx" ON "migration_item"("event_template_folder_id");

-- CreateIndex
CREATE UNIQUE INDEX "migration_item_scope_source_kind_external_id_key" ON "migration_item"("scope", "source", "kind", "external_id");

-- AddForeignKey
ALTER TABLE "migration_import" ADD CONSTRAINT "migration_import_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migration_import" ADD CONSTRAINT "migration_import_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migration_item" ADD CONSTRAINT "migration_item_migration_import_id_fkey" FOREIGN KEY ("migration_import_id") REFERENCES "migration_import"("migration_import_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migration_item" ADD CONSTRAINT "migration_item_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("event_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migration_item" ADD CONSTRAINT "migration_item_athlete_metric_id_fkey" FOREIGN KEY ("athlete_metric_id") REFERENCES "athlete_metric"("athlete_metric_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "migration_item" ADD CONSTRAINT "migration_item_event_template_folder_id_fkey" FOREIGN KEY ("event_template_folder_id") REFERENCES "event_template_folder"("event_template_folder_id") ON DELETE CASCADE ON UPDATE CASCADE;

