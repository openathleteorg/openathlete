-- CreateEnum
CREATE TYPE "coach_athlete_origin" AS ENUM ('INVITED_BY_COACH', 'INVITED_BY_ATHLETE', 'JOIN_LINK', 'CLUB', 'DEMO');

-- AlterTable
ALTER TABLE "coach_athlete" ADD COLUMN     "origin" "coach_athlete_origin";

-- AlterTable
ALTER TABLE "athlete_invitation" ADD COLUMN     "reminded_at" TIMESTAMP(3),
ADD COLUMN     "reminder_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reminders_stopped_at" TIMESTAMP(3);

-- What the existing rows still tell about the origin of a link. An invitation
-- accepted from its email link was deleted, and a join link leaves no trace:
-- those stay null.
UPDATE "coach_athlete" SET "origin" = 'CLUB' WHERE "club_id" IS NOT NULL;

UPDATE "coach_athlete" ca SET "origin" = 'DEMO'
FROM "athlete" a
JOIN "user" u ON u."user_id" = a."user_id"
WHERE a."athlete_id" = ca."athlete_id"
  AND u."demo_owner_id" = ca."user_id"
  AND ca."origin" IS NULL;

UPDATE "coach_athlete" ca SET "origin" = 'INVITED_BY_ATHLETE'
FROM "coach_invitation" ci
JOIN "athlete" a ON a."user_id" = ci."athlete_user_id"
WHERE ci."status" = 'ACCEPTED'
  AND ci."coach_user_id" = ca."user_id"
  AND a."athlete_id" = ca."athlete_id"
  AND ca."origin" IS NULL;

UPDATE "coach_athlete" ca SET "origin" = 'INVITED_BY_COACH'
FROM "athlete_invitation" ai
JOIN "user" u ON lower(u."email") = lower(ai."email")
JOIN "athlete" a ON a."user_id" = u."user_id"
WHERE ai."status" = 'ACCEPTED'
  AND ai."user_id" = ca."user_id"
  AND a."athlete_id" = ca."athlete_id"
  AND ca."origin" IS NULL;
