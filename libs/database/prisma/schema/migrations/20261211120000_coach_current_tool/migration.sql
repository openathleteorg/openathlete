-- CreateEnum
CREATE TYPE "coach_current_tool" AS ENUM ('TRAININGPEAKS', 'NOLIO', 'FINAL_SURGE', 'INTERVALS_ICU', 'SPREADSHEET', 'OTHER');

-- AlterTable
ALTER TABLE "user" ADD COLUMN "coach_current_tool" "coach_current_tool";
