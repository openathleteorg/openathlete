-- The routes a coach keeps to plan with. A copy of one in a session has no
-- day it was run, and a drawn GPX may have no altitude.
-- AlterTable
ALTER TABLE "training_route" ALTER COLUMN "elevation_gain" DROP NOT NULL,
ALTER COLUMN "recorded_at" DROP NOT NULL;

-- CreateTable
CREATE TABLE "coach_route" (
    "coach_route_id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "distance" DOUBLE PRECISION NOT NULL,
    "elevation_gain" DOUBLE PRECISION,
    "points" JSONB NOT NULL,
    "source" TEXT,
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coach_route_pkey" PRIMARY KEY ("coach_route_id")
);

-- CreateIndex
CREATE INDEX "coach_route_user_id_idx" ON "coach_route"("user_id");

-- AddForeignKey
ALTER TABLE "coach_route" ADD CONSTRAINT "coach_route_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

