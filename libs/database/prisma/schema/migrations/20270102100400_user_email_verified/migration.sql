-- AlterTable
ALTER TABLE "user" ADD COLUMN "email_verified_at" TIMESTAMP(3);

-- A password reset goes through the mailbox: those addresses are proven
UPDATE "user" SET "email_verified_at" = "password_changed_at" WHERE "password_changed_at" IS NOT NULL;
