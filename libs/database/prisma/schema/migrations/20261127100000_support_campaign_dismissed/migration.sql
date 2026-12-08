-- When the user closed the banner of a support campaign. Nullable, without
-- a default: nobody has closed one yet.
ALTER TABLE "user" ADD COLUMN "support_campaign_dismissed_at" TIMESTAMP(3);
