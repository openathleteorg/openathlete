ALTER TABLE "garmin_personal_metric_day"
    ADD COLUMN "dispatches" INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN "failures" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "cooldowns" INTEGER NOT NULL DEFAULT 0;
