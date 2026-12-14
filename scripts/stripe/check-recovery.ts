/**
 * Proves on a real Stripe account what stripe-mock cannot: that a payment
 * page left unpaid hands back a recovery link (`after_expiration.recovery`),
 * that the page this link reopens keeps the metadata the webhook reads, and
 * whether Stripe would collect the consent to promotional emails itself
 * (`consent_collection.promotions`, for US businesses only at the time of
 * writing). Test mode only:
 *
 *   pnpm shared build
 *   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe/check-recovery.ts [--wait]
 *
 * Every session it creates is expired before it ends: nothing is left to
 * pay. Exit code 0 when the recovery link works. Node 22.18 or later.
 */
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(
  join(import.meta.dirname, "../../apps/api/package.json"),
);
const Stripe = require("stripe");
const shared = require("@openathlete/shared");

const secretKey = process.env.STRIPE_SECRET_KEY;
if (!secretKey?.startsWith("sk_test_")) {
  console.error("Set STRIPE_SECRET_KEY to a test key (sk_test_...)");
  process.exit(1);
}
const stripe = new Stripe(secretKey, { apiVersion: "2025-11-17.clover" });

const amountCents = shared.tierPrices(
  shared.Offer.SUPPORTER,
  shared.BillingInterval.YEAR,
)[0];
const lookupKey = shared.stripeLookupKey(
  shared.Offer.SUPPORTER,
  shared.BillingInterval.YEAR,
  amountCents,
);
const price = (
  await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })
).data[0];
if (!price) {
  console.error(`No active price ${lookupKey}: run setup-pricing.ts first.`);
  process.exit(1);
}

const metadata = { openathlete_check: "recovery", user_id: "1" };
const base = {
  mode: "subscription",
  line_items: [{ price: price.id, quantity: 1 }],
  allow_promotion_codes: true,
  excluded_payment_method_types: ["paypal"],
  success_url: "https://app.openathlete.org/dashboard/settings",
  cancel_url: "https://app.openathlete.org/dashboard/settings",
  metadata,
  subscription_data: { metadata },
};
const recovery = {
  after_expiration: {
    recovery: { enabled: true, allow_promotion_codes: true },
  },
};

// 1. The recovery link, as the API asks for it
const created = await stripe.checkout.sessions.create({ ...base, ...recovery });
const expired = await stripe.checkout.sessions.expire(created.id);
const url = expired.after_expiration?.recovery?.url;
if (!url) {
  console.error(`No recovery link on the expired session ${created.id}`);
  process.exit(1);
}
console.log(`Expired session ${created.id} carries a recovery link.`);

// 2. Opening it makes a copy, in a browser only (the page is a script):
// with --wait, open the link printed here and the copy is checked
if (process.argv.includes("--wait")) {
  console.log(`Open this link in a browser within two minutes:\n${url}`);
  let copy;
  for (let attempt = 0; attempt < 60 && !copy; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    // Found by listing: search lags
    const recent = await stripe.checkout.sessions.list({ limit: 20 });
    copy = recent.data.find((session) => session.recovered_from === created.id);
  }
  if (!copy) {
    console.error("No session was reopened from the recovery link.");
    process.exit(1);
  }
  const kept = copy.metadata?.user_id === metadata.user_id;
  console.log(
    `Reopened as ${copy.id}: metadata ${kept ? "kept" : "LOST"}, PayPal ${copy.payment_method_types.includes("paypal") ? "OFFERED" : "left out"}, recovery of the copy ${copy.after_expiration?.recovery?.enabled ? "on" : "off"}.`,
  );
  if (copy.status === "open") await stripe.checkout.sessions.expire(copy.id);
  if (!kept) process.exit(1);
}

// 3. Would Stripe collect the promotional consent itself?
try {
  const asked = await stripe.checkout.sessions.create({
    ...base,
    ...recovery,
    consent_collection: { promotions: "auto" },
  });
  await stripe.checkout.sessions.expire(asked.id);
  console.log(
    "Stripe accepts consent_collection.promotions on this account (it only shows the box where its rules allow).",
  );
} catch (error) {
  console.log(
    `Stripe refuses consent_collection.promotions on this account: ${error instanceof Error ? error.message : String(error)}`,
  );
}
