-- A club pays for the Club plan or for Organisation at a tier of athletes.
-- Existing rows are Club plans; adding a column with a default is instant.
CREATE TYPE "club_plan_offer" AS ENUM ('CLUB', 'ORGANISATION');

ALTER TABLE "club_subscription"
  ADD COLUMN "offer" "club_plan_offer" NOT NULL DEFAULT 'CLUB',
  ADD COLUMN "athlete_limit" INTEGER,
  ADD COLUMN "commitment_ends_at" TIMESTAMP(3);
