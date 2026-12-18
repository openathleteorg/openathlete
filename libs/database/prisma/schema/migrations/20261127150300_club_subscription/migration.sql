-- The Club plan belongs to a club, not to a user: its own table. Deleted
-- with the club.
CREATE TABLE "club_subscription" (
    "club_subscription_id" SERIAL NOT NULL,
    "status" "subscription_status" NOT NULL DEFAULT 'active',
    "current_period_end" TIMESTAMP(3),
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "stripe_customer_id" TEXT,
    "stripe_subscription_id" TEXT,
    "club_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "club_subscription_pkey" PRIMARY KEY ("club_subscription_id")
);

CREATE UNIQUE INDEX "club_subscription_stripe_subscription_id_key" ON "club_subscription"("stripe_subscription_id");
CREATE UNIQUE INDEX "club_subscription_club_id_key" ON "club_subscription"("club_id");

ALTER TABLE "club_subscription" ADD CONSTRAINT "club_subscription_club_id_fkey" FOREIGN KEY ("club_id") REFERENCES "club"("club_id") ON DELETE CASCADE ON UPDATE CASCADE;
