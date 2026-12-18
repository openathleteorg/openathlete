-- CreateTable
CREATE TABLE "sleep_night" (
    "sleep_night_id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "source" "connector_provider" NOT NULL,
    "start_at" TIMESTAMP(3) NOT NULL,
    "end_at" TIMESTAMP(3) NOT NULL,
    "utc_offset_minutes" INTEGER NOT NULL,
    "heart_rate" JSONB,
    "stages" JSONB,
    "hrv" JSONB,
    "hr_min" INTEGER,
    "hr_min_at" TIMESTAMP(3),
    "hr_avg" DOUBLE PRECISION,
    "hr_first_hour_avg" DOUBLE PRECISION,
    "hr_coverage" INTEGER,
    "athlete_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sleep_night_pkey" PRIMARY KEY ("sleep_night_id")
);

-- CreateIndex
CREATE INDEX "sleep_night_athlete_id_start_at_idx" ON "sleep_night"("athlete_id", "start_at");

-- CreateIndex
CREATE UNIQUE INDEX "sleep_night_athlete_id_date_source_key" ON "sleep_night"("athlete_id", "date", "source");

-- AddForeignKey
ALTER TABLE "sleep_night" ADD CONSTRAINT "sleep_night_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;
