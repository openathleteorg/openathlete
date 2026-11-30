-- Coach and Coach Pro go on sale. Alone in its migration: PostgreSQL does
-- not let a new enum value be used in the transaction that adds it.
ALTER TYPE "subscription_plan" ADD VALUE 'COACH';
ALTER TYPE "subscription_plan" ADD VALUE 'COACH_PRO';
