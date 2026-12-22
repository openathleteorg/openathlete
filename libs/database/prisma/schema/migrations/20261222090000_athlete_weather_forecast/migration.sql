-- CreateTable
CREATE TABLE "public"."athlete_weather_forecast_day" (
    "athlete_weather_forecast_day_id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "temp_max_c" DOUBLE PRECISION,
    "temp_min_c" DOUBLE PRECISION,
    "weather_code" INTEGER,
    "provider" TEXT,
    "athlete_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "athlete_weather_forecast_day_pkey" PRIMARY KEY ("athlete_weather_forecast_day_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "athlete_weather_forecast_day_athlete_id_date_key" ON "public"."athlete_weather_forecast_day"("athlete_id", "date");

-- AddForeignKey
ALTER TABLE "public"."athlete_weather_forecast_day" ADD CONSTRAINT "athlete_weather_forecast_day_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "public"."athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: the place whose forecast the calendar shows, set by the athlete,
-- and whether the calendar shows it at all
ALTER TABLE "public"."athlete_settings" ADD COLUMN "weather_location_name" TEXT,
ADD COLUMN "weather_location_latitude" DOUBLE PRECISION,
ADD COLUMN "weather_location_longitude" DOUBLE PRECISION,
ADD COLUMN "weather_location_enabled" BOOLEAN NOT NULL DEFAULT true;
