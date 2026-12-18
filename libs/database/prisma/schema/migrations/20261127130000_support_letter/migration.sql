-- The letter of a support campaign: when the app showed it to the user
-- (nullable, without a default: nobody has seen one yet), and the email
-- that carries it.
ALTER TABLE "user" ADD COLUMN "support_letter_seen_at" TIMESTAMP(3);

ALTER TYPE "lifecycle_email_kind" ADD VALUE 'SUPPORT_LETTER';
