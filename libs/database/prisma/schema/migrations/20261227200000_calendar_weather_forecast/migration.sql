-- CreateTable: the forecast under the calendar's days, per grid cell and day
CREATE TABLE "public"."weather_forecast_day" (
    "weather_forecast_day_id" SERIAL NOT NULL,
    "cell_latitude" DOUBLE PRECISION NOT NULL,
    "cell_longitude" DOUBLE PRECISION NOT NULL,
    "date" DATE NOT NULL,
    "temp_max_c" DOUBLE PRECISION,
    "temp_min_c" DOUBLE PRECISION,
    "weather_code" INTEGER,
    "provider" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "weather_forecast_day_pkey" PRIMARY KEY ("weather_forecast_day_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "weather_forecast_day_cell_latitude_cell_longitude_date_key" ON "public"."weather_forecast_day"("cell_latitude", "cell_longitude", "date");

-- AlterTable: the place whose forecast the calendar shows, set by the athlete,
-- whether the calendar shows it at all, and when it was last read
ALTER TABLE "public"."athlete_settings" ADD COLUMN "weather_location_name" TEXT,
ADD COLUMN "weather_location_latitude" DOUBLE PRECISION,
ADD COLUMN "weather_location_longitude" DOUBLE PRECISION,
ADD COLUMN "weather_location_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "weather_last_seen_at" TIMESTAMP(3);
