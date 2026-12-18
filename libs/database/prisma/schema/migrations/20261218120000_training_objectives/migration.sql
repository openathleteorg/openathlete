-- CreateEnum
CREATE TYPE "training_objective" AS ENUM ('RECOVERY', 'ENDURANCE', 'TEMPO', 'SWEET_SPOT', 'THRESHOLD', 'VO2_MAX', 'ANAEROBIC', 'SPRINT', 'STRENGTH', 'MOBILITY', 'TECHNIQUE', 'CADENCE', 'CLIMBING');

-- AlterTable
ALTER TABLE "event_training" ADD COLUMN "objectives" "training_objective"[] NOT NULL DEFAULT ARRAY[]::"training_objective"[];
