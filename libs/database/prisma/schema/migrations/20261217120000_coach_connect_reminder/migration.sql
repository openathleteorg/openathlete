-- AlterTable
ALTER TABLE "coach_athlete" ADD COLUMN "connect_reminded_at" TIMESTAMP(3);

-- An athlete who joined through their coach's link left the email invitation
-- of the same coach open: the coach saw someone already in their roster as
-- still waiting. Joining now closes it; these are the ones left from before.
DELETE FROM "athlete_invitation" i
USING "user" u, "athlete" a, "coach_athlete" ca
WHERE lower(u."email") = lower(i."email")
  AND a."user_id" = u."user_id"
  AND ca."athlete_id" = a."athlete_id"
  AND ca."user_id" = i."user_id"
  AND (i."status" IS NULL OR i."status" = 'PENDING');
