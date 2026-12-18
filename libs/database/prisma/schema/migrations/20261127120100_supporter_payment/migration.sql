-- One row per paid one-time Supporter payment: what makes its webhook
-- idempotent, and where a refund finds the months to take back.
CREATE TABLE "supporter_payment" (
    "supporter_payment_id" SERIAL NOT NULL,
    "stripe_checkout_session_id" TEXT NOT NULL,
    "stripe_payment_intent_id" TEXT,
    "amount_cents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "months" INTEGER NOT NULL,
    "terms_of_sale_version" TEXT,
    "terms_accepted_at" TIMESTAMP(3),
    "refunded_at" TIMESTAMP(3),
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supporter_payment_pkey" PRIMARY KEY ("supporter_payment_id")
);

CREATE UNIQUE INDEX "supporter_payment_stripe_checkout_session_id_key" ON "supporter_payment"("stripe_checkout_session_id");
CREATE UNIQUE INDEX "supporter_payment_stripe_payment_intent_id_key" ON "supporter_payment"("stripe_payment_intent_id");
CREATE INDEX "supporter_payment_user_id_idx" ON "supporter_payment"("user_id");

ALTER TABLE "supporter_payment" ADD CONSTRAINT "supporter_payment_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;
