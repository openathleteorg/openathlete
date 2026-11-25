-- CreateTable
CREATE TABLE "world_ride_day" (
    "user_id" INTEGER NOT NULL,
    "day" DATE NOT NULL,
    "riding_s" INTEGER NOT NULL DEFAULT 0,
    "distance_m" INTEGER NOT NULL DEFAULT 0,
    "ascent_m" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "world_ride_day_pkey" PRIMARY KEY ("user_id","day")
);

-- CreateTable
CREATE TABLE "world_goal" (
    "world_goal_id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "goal_id" TEXT NOT NULL,
    "sparks" INTEGER NOT NULL,
    "reached_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "world_goal_pkey" PRIMARY KEY ("world_goal_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "world_goal_user_id_goal_id_key" ON "world_goal"("user_id", "goal_id");

-- AddForeignKey
ALTER TABLE "world_ride_day" ADD CONSTRAINT "world_ride_day_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "world_goal" ADD CONSTRAINT "world_goal_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

