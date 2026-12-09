-- The support card after a moment of value: when it was last closed or followed
ALTER TABLE "user" ADD COLUMN "supporter_value_card_at" TIMESTAMP(3);
