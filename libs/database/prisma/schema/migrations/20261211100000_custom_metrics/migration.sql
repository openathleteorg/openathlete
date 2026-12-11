-- CreateEnum
CREATE TYPE "custom_metric_direction" AS ENUM ('UP', 'DOWN', 'NEUTRAL');

-- CreateTable
CREATE TABLE "custom_metric" (
    "custom_metric_id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "direction" "custom_metric_direction" NOT NULL DEFAULT 'NEUTRAL',
    "decimals" INTEGER NOT NULL DEFAULT 1,
    "athlete_can_log" BOOLEAN NOT NULL DEFAULT false,
    "template" TEXT,
    "archived_at" TIMESTAMP(3),
    "coach_user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_metric_pkey" PRIMARY KEY ("custom_metric_id")
);

-- CreateTable
CREATE TABLE "custom_metric_value" (
    "custom_metric_value_id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "custom_metric_id" INTEGER NOT NULL,
    "athlete_id" INTEGER NOT NULL,
    "entered_by_user_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_metric_value_pkey" PRIMARY KEY ("custom_metric_value_id")
);

-- CreateIndex
CREATE INDEX "custom_metric_coach_user_id_idx" ON "custom_metric"("coach_user_id");

-- CreateIndex
CREATE INDEX "custom_metric_value_athlete_id_date_idx" ON "custom_metric_value"("athlete_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "custom_metric_value_custom_metric_id_athlete_id_date_key" ON "custom_metric_value"("custom_metric_id", "athlete_id", "date");

-- AddForeignKey
ALTER TABLE "custom_metric" ADD CONSTRAINT "custom_metric_coach_user_id_fkey" FOREIGN KEY ("coach_user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_metric_value" ADD CONSTRAINT "custom_metric_value_custom_metric_id_fkey" FOREIGN KEY ("custom_metric_id") REFERENCES "custom_metric"("custom_metric_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_metric_value" ADD CONSTRAINT "custom_metric_value_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_metric_value" ADD CONSTRAINT "custom_metric_value_entered_by_user_id_fkey" FOREIGN KEY ("entered_by_user_id") REFERENCES "user"("user_id") ON DELETE SET NULL ON UPDATE CASCADE;

