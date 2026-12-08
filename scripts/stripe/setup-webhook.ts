/**
 * Makes the Stripe webhook endpoint of the API listen to every event the
 * API handles. A one-time payment is confirmed by events a subscription
 * never sends (a bank debit that settles days later), so the list changes
 * with the code: run this after a deployment that handles a new event.
 * Idempotent, and it only ever adds: events the endpoint already listens
 * to are kept.
 *
 *   STRIPE_SECRET_KEY=sk_test_... STRIPE_WEBHOOK_URL=https://api.example.org/subscription/webhook \
 *     node scripts/stripe/setup-webhook.ts            # what it would do
 *   ... node scripts/stripe/setup-webhook.ts --apply
 *
 * The endpoint is found by its URL; it is not created here, since Stripe
 * shows a new endpoint's signing secret once, in the Dashboard. Node 22.18
 * or later runs the TypeScript as is.
 */
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(
  join(import.meta.dirname, "../../apps/api/package.json"),
);
const Stripe = require("stripe");

/** The events of StripeWebhookController */
const EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
  "charge.refunded",
];

const apply = process.argv.includes("--apply");
const secretKey = process.env.STRIPE_SECRET_KEY;
const url = process.env.STRIPE_WEBHOOK_URL;
if (!secretKey || !url) {
  console.error(
    "Set STRIPE_SECRET_KEY (a test key first) and STRIPE_WEBHOOK_URL (the endpoint's URL, as Stripe lists it)",
  );
  process.exit(1);
}
const stripe = new Stripe(secretKey, { apiVersion: "2025-11-17.clover" });
console.log(
  `Stripe account in ${secretKey.startsWith("sk_live_") ? "LIVE" : "test"} mode`,
);

const endpoints = await stripe.webhookEndpoints.list({ limit: 100 });
const endpoint = endpoints.data.find(
  (item: { url: string }) => item.url === url,
);
if (!endpoint) {
  console.error(
    `No webhook endpoint with the URL ${url}. Those of this account: ${
      endpoints.data.map((item: { url: string }) => item.url).join(", ") ||
      "none"
    }`,
  );
  process.exit(1);
}

const current: string[] = endpoint.enabled_events;
if (current.includes("*")) {
  console.log(`Endpoint ${endpoint.id} listens to every event: nothing to do.`);
  process.exit(0);
}
const missing = EVENTS.filter((event) => !current.includes(event));
if (missing.length === 0) {
  console.log(`Endpoint ${endpoint.id} is up to date.`);
  process.exit(0);
}
console.log(
  `${apply ? "" : "[dry run] "}add to endpoint ${endpoint.id}: ${missing.join(", ")}`,
);
if (apply) {
  await stripe.webhookEndpoints.update(endpoint.id, {
    enabled_events: [...current, ...missing],
  });
  console.log("Done.");
} else {
  console.log("Run again with --apply.");
}
