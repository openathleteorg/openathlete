-- When a coach last asked an athlete to allow their AI assistant, so that the
-- athlete gets one such email every few days at most
ALTER TABLE "coach_athlete" ADD COLUMN "ai_access_asked_at" TIMESTAMP(3);
