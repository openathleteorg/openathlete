/**
 * Proves that Stripe accepts a checkout session asking for the terms of
 * sale on the payment page, which it refuses while the terms of service URL
 * is missing from the account (Dashboard > Settings > Public details; no
 * API sets it on one's own account). Run it before setting
 * STRIPE_CHECKOUT_TERMS_CONSENT=true, in test mode then in live mode:
 *
 *   pnpm shared build
 *   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe/check-checkout.ts
 *   STRIPE_SECRET_KEY=sk_live_... node scripts/stripe/check-checkout.ts
 *
 * It creates a session for the lowest yearly Supporter price, exactly as
 * the API would, and expires it at once: nobody is charged, and nothing is
 * left to pay. Exit code 0 when the consent can be turned on. Node 22.18 or
 * later runs the TypeScript as is.
 */
import { createRequire } from "node:module";
import { join } from "node:path";

// Stripe and the offers table are dependencies of the API
const require = createRequire(
  join(import.meta.dirname, "../../apps/api/package.json"),
);
const Stripe = require("stripe");
const shared = require("@openathlete/shared");

const secretKey = process.env.STRIPE_SECRET_KEY;
if (!secretKey) {
  console.error("Set STRIPE_SECRET_KEY (a test key first: sk_test_...)");
  process.exit(1);
}
const stripe = new Stripe(secretKey, { apiVersion: "2025-11-17.clover" });
const mode = secretKey.startsWith("sk_live_") ? "LIVE" : "test";
console.log(`Stripe account in ${mode} mode`);

const amountCents = shared.tierPrices(
  shared.Offer.SUPPORTER,
  shared.BillingInterval.YEAR,
)[0];
const lookupKey = shared.stripeLookupKey(
  shared.Offer.SUPPORTER,
  shared.BillingInterval.YEAR,
  amountCents,
);
const prices = await stripe.prices.list({
  lookup_keys: [lookupKey],
  active: true,
  limit: 1,
});
const price = prices.data[0];
if (!price) {
  console.error(
    `No active price ${lookupKey}: run the catalogue setup script of scripts/stripe first.`,
  );
  process.exit(1);
}

let session;
try {
  session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: price.id, quantity: 1 }],
    consent_collection: { terms_of_service: "required" },
    custom_text: {
      terms_of_service_acceptance: {
        message:
          "I accept the [terms of sale](https://openathlete.org/terms-of-sale).",
      },
    },
    success_url: "https://app.openathlete.org/dashboard/settings",
    cancel_url: "https://app.openathlete.org/dashboard/settings",
    metadata: { openathlete_check: "terms_consent" },
  });
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Stripe refused the session: ${message}`);
  console.error(
    "Set the terms of service URL in the Stripe Dashboard (Settings > Public details), then run this again. Keep STRIPE_CHECKOUT_TERMS_CONSENT unset until it passes.",
  );
  process.exit(1);
}

// Nothing was paid; the session must not stay open either
await stripe.checkout.sessions.expire(session.id);
console.log(
  `Stripe accepts the terms consent (session ${session.id} created, then expired).`,
);
console.log("STRIPE_CHECKOUT_TERMS_CONSENT=true can be set in this mode.");
