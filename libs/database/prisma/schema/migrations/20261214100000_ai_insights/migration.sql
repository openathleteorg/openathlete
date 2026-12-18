-- The AI assistants: weekly review, session explanation, athlete digest,
-- reply drafts, note suggestions and plan import. Each result is generated
-- in a background job and kept in ai_insight
ALTER TYPE "ai_task" ADD VALUE 'TRAINING_INSIGHTS';
ALTER TYPE "ai_task" ADD VALUE 'PLAN_IMPORT';
ALTER TYPE "ai_task" ADD VALUE 'COACH_WRITING';

-- CreateEnum
CREATE TYPE "ai_insight_kind" AS ENUM ('WEEKLY_REVIEW', 'SESSION_EXPLANATION', 'ATHLETE_DIGEST', 'REPLY_DRAFT', 'NOTE_SUGGESTIONS', 'PLAN_IMPORT');

-- CreateEnum
CREATE TYPE "ai_insight_status" AS ENUM ('PENDING', 'READY', 'FAILED');

-- CreateTable
CREATE TABLE "ai_insight" (
    "ai_insight_id" SERIAL NOT NULL,
    "kind" "ai_insight_kind" NOT NULL,
    "status" "ai_insight_status" NOT NULL DEFAULT 'PENDING',
    "subject_key" TEXT NOT NULL,
    "input" JSONB,
    "result" JSONB,
    "error_code" TEXT,
    "error_detail" TEXT,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_id" INTEGER NOT NULL,
    "athlete_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_insight_pkey" PRIMARY KEY ("ai_insight_id")
);

-- CreateIndex
CREATE INDEX "ai_insight_athlete_id_idx" ON "ai_insight"("athlete_id");

-- CreateIndex
CREATE UNIQUE INDEX "ai_insight_user_id_kind_subject_key_key" ON "ai_insight"("user_id", "kind", "subject_key");

-- AddForeignKey
ALTER TABLE "ai_insight" ADD CONSTRAINT "ai_insight_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_insight" ADD CONSTRAINT "ai_insight_athlete_id_fkey" FOREIGN KEY ("athlete_id") REFERENCES "athlete"("athlete_id") ON DELETE CASCADE ON UPDATE CASCADE;
