-- Opt-in menstrual cycle tracking (#249). Only new, empty tables: nothing is on
-- until an athlete turns it on, and nothing is shared until they pick a coach.

-- CreateEnum
CREATE TYPE "menstrual_flow" AS ENUM ('NONE', 'SPOTTING', 'LIGHT', 'MEDIUM', 'HEAVY');

-- CreateTable
CREATE TABLE "menstrual_settings" (
    "athlete_id" INTEGER NOT NULL,
    "enabled_at" TIMESTAMP(3),
    "hormonal_contraception" BOOLEAN,
    "ai_enabled_at" TIMESTAMP(3),
    "alerts_paused_since" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menstrual_settings_pkey" PRIMARY KEY ("athlete_id")
);

-- CreateTable
CREATE TABLE "menstrual_period" (
    "menstrual_period_id" SERIAL NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "source" "connector_provider",
    "external_id" TEXT,
    "external_updated_at" TIMESTAMP(3),
    "athlete_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menstrual_period_pkey" PRIMARY KEY ("menstrual_period_id")
);

-- CreateTable
CREATE TABLE "menstrual_day_log" (
    "menstrual_day_log_id" SERIAL NOT NULL,
    "date" DATE NOT NULL,
    "flow" "menstrual_flow",
    "athlete_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "menstrual_day_log_pkey" PRIMARY KEY ("menstrual_day_log_id")
);

-- CreateTable
CREATE TABLE "menstrual_day_symptom" (
    "symptom" TEXT NOT NULL,
    "severity" SMALLINT NOT NULL,
    "menstrual_day_log_id" INTEGER NOT NULL,

    CONSTRAINT "menstrual_day_symptom_pkey" PRIMARY KEY ("menstrual_day_log_id","symptom")
);

-- CreateTable
CREATE TABLE "menstrual_share" (
    "menstrual_share_id" SERIAL NOT NULL,
    "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "athlete_id" INTEGER NOT NULL,
    "coach_user_id" INTEGER NOT NULL,

    CONSTRAINT "menstrual_share_pkey" PRIMARY KEY ("menstrual_share_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "menstrual_period_athlete_id_start_date_key" ON "menstrual_period"("athlete_id", "start_date");

-- CreateIndex
CREATE UNIQUE INDEX "menstrual_day_log_athlete_id_date_key" ON "menstrual_day_log"("athlete_id", "date");

-- CreateIndex
CREATE INDEX "menstrual_share_coach_user_id_idx" ON "menstrual_share"("coach_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "menstrual_share_athlete_id_coach_user_id_key" ON "menstrual_share"("athlete_id", "coach_user_id");

-- AddForeignKey
ALTER TABLE "menstrual_settings" ADD CONSTRAINT "menstrual_settings_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menstrual_period" ADD CONSTRAINT "menstrual_period_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menstrual_day_log" ADD CONSTRAINT "menstrual_day_log_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menstrual_day_symptom" ADD CONSTRAINT "menstrual_day_symptom_menstrual_day_log_id_fkey" FOREIGN KEY ("menstrual_day_log_id") REFERENCES "menstrual_day_log"("menstrual_day_log_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 0 absent, 1 mild, 2 moderate, 3 severe
ALTER TABLE "menstrual_day_symptom" ADD CONSTRAINT "menstrual_day_symptom_severity_check" CHECK ("severity" BETWEEN 0 AND 3);

-- AddForeignKey
ALTER TABLE "menstrual_share" ADD CONSTRAINT "menstrual_share_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menstrual_share" ADD CONSTRAINT "menstrual_share_coach_user_id_fkey" FOREIGN KEY ("coach_user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;
