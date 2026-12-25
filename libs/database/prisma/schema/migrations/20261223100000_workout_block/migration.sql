-- CreateTable
CREATE TABLE "workout_block" (
    "workout_block_id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "sport" "sport_type" NOT NULL,
    "steps" JSONB NOT NULL,
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workout_block_pkey" PRIMARY KEY ("workout_block_id")
);

-- CreateIndex
CREATE INDEX "workout_block_user_id_idx" ON "workout_block"("user_id");

-- AddForeignKey
ALTER TABLE "workout_block" ADD CONSTRAINT "workout_block_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;
