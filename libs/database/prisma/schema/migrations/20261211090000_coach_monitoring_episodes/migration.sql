-- CreateEnum
CREATE TYPE "monitoring_level" AS ENUM ('WATCH', 'ALERT');

-- CreateTable
CREATE TABLE "coach_monitoring_episode" (
    "episode_id" SERIAL NOT NULL,
    "metric_key" TEXT NOT NULL,
    "level" "monitoring_level" NOT NULL,
    "started_on" DATE NOT NULL,
    "normal_since" DATE,
    "notified_at" TIMESTAMP(3),
    "resolved_at" TIMESTAMP(3),
    "acknowledged_at" TIMESTAMP(3),
    "current" DOUBLE PRECISION,
    "low" DOUBLE PRECISION,
    "high" DOUBLE PRECISION,
    "coach_user_id" INTEGER NOT NULL,
    "athlete_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_monitoring_episode_pkey" PRIMARY KEY ("episode_id")
);

-- CreateTable
CREATE TABLE "coach_monitoring_check" (
    "monitoring_check_id" SERIAL NOT NULL,
    "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "evaluated_on" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "coach_user_id" INTEGER NOT NULL,
    "athlete_id" INTEGER NOT NULL,

    CONSTRAINT "coach_monitoring_check_pkey" PRIMARY KEY ("monitoring_check_id")
);

-- CreateIndex
CREATE INDEX "coach_monitoring_episode_coach_user_id_athlete_id_idx" ON "coach_monitoring_episode"("coach_user_id", "athlete_id");

-- CreateIndex
CREATE INDEX "coach_monitoring_episode_athlete_id_idx" ON "coach_monitoring_episode"("athlete_id");

-- CreateIndex
CREATE INDEX "coach_monitoring_check_athlete_id_idx" ON "coach_monitoring_check"("athlete_id");

-- CreateIndex
CREATE UNIQUE INDEX "coach_monitoring_check_coach_user_id_athlete_id_key" ON "coach_monitoring_check"("coach_user_id", "athlete_id");

-- AddForeignKey
ALTER TABLE "coach_monitoring_episode" ADD CONSTRAINT "coach_monitoring_episode_coach_user_id_fkey" FOREIGN KEY ("coach_user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_monitoring_episode" ADD CONSTRAINT "coach_monitoring_episode_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_monitoring_check" ADD CONSTRAINT "coach_monitoring_check_coach_user_id_fkey" FOREIGN KEY ("coach_user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coach_monitoring_check" ADD CONSTRAINT "coach_monitoring_check_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One open episode per coach, athlete and metric: the API and the worker
-- both evaluate, and the second insert fails instead of a second push
CREATE UNIQUE INDEX "coach_monitoring_episode_open_key" ON "coach_monitoring_episode"("coach_user_id", "athlete_id", "metric_key") WHERE "resolved_at" IS NULL;
