-- A coach's questions about an athlete, answered from read-only data tools:
-- a model setting of its own, and an insight kind for the job that answers
ALTER TYPE "ai_task" ADD VALUE 'COACH_ASSISTANT';
ALTER TYPE "ai_insight_kind" ADD VALUE 'COACH_ASSISTANT';
