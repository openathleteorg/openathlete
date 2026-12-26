-- The route planned for a session: a new table, nothing existing changes.
-- CreateTable
CREATE TABLE "training_route" (
    "training_route_id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "distance" DOUBLE PRECISION NOT NULL,
    "elevation_gain" DOUBLE PRECISION NOT NULL,
    "points" JSONB NOT NULL,
    "source" TEXT,
    "recorded_at" TIMESTAMP(3) NOT NULL,
    "event_training_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "training_route_pkey" PRIMARY KEY ("training_route_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "training_route_event_training_id_key" ON "training_route"("event_training_id");

-- AddForeignKey
ALTER TABLE "training_route" ADD CONSTRAINT "training_route_event_training_id_fkey" FOREIGN KEY ("event_training_id") REFERENCES "event_training"("event_training_id") ON DELETE CASCADE ON UPDATE CASCADE;

