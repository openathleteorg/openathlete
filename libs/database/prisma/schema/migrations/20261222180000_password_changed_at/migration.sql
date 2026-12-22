-- When the password was last reset: session tokens issued before are refused.
-- Null for everyone at first, so nobody is signed out by the upgrade.
ALTER TABLE "public"."user" ADD COLUMN "password_changed_at" TIMESTAMP(3);
