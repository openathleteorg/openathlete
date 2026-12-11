-- CreateTable
CREATE TABLE "metric_batch" (
    "metric_batch_id" SERIAL NOT NULL,
    "coach_user_id" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "undone_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "metric_batch_pkey" PRIMARY KEY ("metric_batch_id")
);

-- CreateTable
CREATE TABLE "metric_batch_entry" (
    "metric_batch_entry_id" SERIAL NOT NULL,
    "metric_batch_id" INTEGER NOT NULL,
    "athlete_id" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "previous_value" DOUBLE PRECISION,
    "previous_source" "connector_provider",

    CONSTRAINT "metric_batch_entry_pkey" PRIMARY KEY ("metric_batch_entry_id")
);

-- CreateIndex
CREATE INDEX "metric_batch_created_at_idx" ON "metric_batch"("created_at");

-- CreateIndex
CREATE INDEX "metric_batch_entry_metric_batch_id_idx" ON "metric_batch_entry"("metric_batch_id");

-- CreateIndex
CREATE INDEX "metric_batch_entry_athlete_id_idx" ON "metric_batch_entry"("athlete_id");

-- AddForeignKey
ALTER TABLE "metric_batch" ADD CONSTRAINT "metric_batch_coach_user_id_fkey" FOREIGN KEY ("coach_user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "metric_batch_entry" ADD CONSTRAINT "metric_batch_entry_metric_batch_id_fkey" FOREIGN KEY ("metric_batch_id") REFERENCES "metric_batch"("metric_batch_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "metric_batch_entry" ADD CONSTRAINT "metric_batch_entry_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;

