-- CreateEnum
CREATE TYPE "swim_stroke" AS ENUM ('FREESTYLE', 'BACKSTROKE', 'BREASTSTROKE', 'BUTTERFLY', 'IM', 'RIMO', 'MIXED', 'CHOICE');

-- CreateEnum
CREATE TYPE "swim_drill" AS ENUM ('KICK', 'PULL', 'DRILL');

-- CreateEnum
CREATE TYPE "swim_equipment" AS ENUM ('FINS', 'KICKBOARD', 'PADDLES', 'PULL_BUOY', 'SNORKEL');

-- AlterTable
ALTER TABLE "workout_step" ADD COLUMN     "swim_drill" "swim_drill",
ADD COLUMN     "swim_equipment" "swim_equipment",
ADD COLUMN     "swim_stroke" "swim_stroke";
