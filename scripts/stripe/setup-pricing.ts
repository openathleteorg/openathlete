/**
 * Creates or updates the Stripe products and prices of the offers on sale,
 * with stable lookup keys the API finds them by (supporter_800_month,
 * supporter_5000_once...). Idempotent: run it again after a change of the
 * offers table.
 *
 * Prices are VAT included (tax_behavior: inclusive). A price's amount
 * cannot change in Stripe: when it differs, a new price takes the lookup
 * key over (transfer_lookup_key) and the old one is archived. Existing
 * subscriptions keep their price, founders' included.
 *
 * It ends with a review of the catalogue: prices carrying one of our lookup
 * keys that the offers table no longer sells are listed, never touched.
 *
 * Run it yourself, in test mode first:
 *
 *   pnpm shared build
 *   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe/setup-pricing.ts
 *   STRIPE_SECRET_KEY=sk_test_... node scripts/stripe/setup-pricing.ts --apply
 *
 * Without --apply it only says what it would do. Node 22.18 or later runs
 * the TypeScript as is.
 */
import { createRequire } from "node:module";
import { join } from "node:path";

// Stripe and the offers table are dependencies of the API
const require = createRequire(
  join(import.meta.dirname, "../../apps/api/package.json"),
);
const Stripe = require("stripe");
const shared = require("@openathlete/shared");

interface PriceSpec {
  lookupKey: string;
  /** "once" is a one-time price: it buys a fixed time, and never renews */
  interval: "month" | "year" | "once";
  amountCents: number;
}

interface ProductSpec {
  /** metadata.openathlete_offer, how the script finds the product again */
  offer: string;
  name: string;
  description: string;
  prices: PriceSpec[];
}

/** The offers sold through Stripe today; the others join when they go on sale */
const PRODUCTS: ProductSpec[] = [
  {
    offer: shared.Offer.SUPPORTER,
    name: "OpenAthlete Supporter",
    description:
      "Funds an open-source training platform. Includes AI on the instance keys, within a weekly allowance.",
    prices: shared.stripePricesOf(shared.Offer.SUPPORTER),
  },
];

const apply = process.argv.includes("--apply");
const secretKey = process.env.STRIPE_SECRET_KEY;
if (!secretKey) {
  console.error("Set STRIPE_SECRET_KEY (a test key first: sk_test_...)");
  process.exit(1);
}
const stripe = new Stripe(secretKey, { apiVersion: "2025-11-17.clover" });
const mode = secretKey.startsWith("sk_live_") ? "LIVE" : "test";

const done: string[] = [];
const say = (line: string) => {
  done.push(line);
  console.log(`${apply ? "" : "[dry run] "}${line}`);
};

const euros = (cents: number) => `${cents / 100} €`;
const describe = (price: PriceSpec) =>
  price.interval === "once"
    ? `${euros(price.amountCents)} once`
    : `${euros(price.amountCents)} a ${price.interval}`;

async function findProduct(offer: string) {
  const found = await stripe.products.search({
    query: `metadata['openathlete_offer']:'${offer}'`,
  });
  return found.data[0] ?? null;
}

async function setUpProduct(spec: ProductSpec) {
  let product = await findProduct(spec.offer);
  if (!product) {
    say(`create product "${spec.name}"`);
    if (apply) {
      product = await stripe.products.create({
        name: spec.name,
        description: spec.description,
        tax_code: "txcd_10103001", // Software as a service, business use
        metadata: { openathlete_offer: spec.offer },
      });
    }
  } else if (
    product.name !== spec.name ||
    product.description !== spec.description ||
    !product.active
  ) {
    say(`update product "${spec.name}" (${product.id})`);
    if (apply) {
      product = await stripe.products.update(product.id, {
        name: spec.name,
        description: spec.description,
        active: true,
      });
    }
  } else {
    console.log(`product "${spec.name}" is up to date (${product.id})`);
  }

  const existing = await stripe.prices.list({
    lookup_keys: spec.prices.map((price) => price.lookupKey),
    limit: 100,
  });
  for (const price of spec.prices) {
    const current = existing.data.find(
      (item: { lookup_key: string }) => item.lookup_key === price.lookupKey,
    );
    const sameBilling =
      price.interval === "once"
        ? current?.type === "one_time"
        : current?.recurring?.interval === price.interval;
    const matches =
      current &&
      current.active &&
      current.unit_amount === price.amountCents &&
      current.currency === "eur" &&
      sameBilling &&
      current.tax_behavior === "inclusive" &&
      current.product === product?.id;
    if (matches) {
      console.log(`price ${price.lookupKey} is up to date (${current.id})`);
      continue;
    }
    say(
      `${current ? "replace" : "create"} price ${price.lookupKey}: ${describe(price)}, VAT included`,
    );
    if (!apply || !product) continue;
    await stripe.prices.create({
      product: product.id,
      currency: "eur",
      unit_amount: price.amountCents,
      ...(price.interval !== "once" && {
        recurring: { interval: price.interval },
      }),
      tax_behavior: "inclusive",
      lookup_key: price.lookupKey,
      transfer_lookup_key: true,
      nickname: `${spec.name}, ${describe(price)}`,
    });
    // Subscriptions on the old price keep it; new ones get the new price
    if (current?.active) {
      await stripe.prices.update(current.id, { active: false });
    }
  }
  return product;
}

/**
 * Active prices of our products that the offers table no longer names:
 * an amount that changed, an offer withdrawn. They may still bill running
 * subscriptions, so they are reported and left alone.
 */
async function reviewCatalogue(productIds: string[]) {
  const wanted = new Set(
    PRODUCTS.flatMap((spec) => spec.prices.map((price) => price.lookupKey)),
  );
  for (const product of productIds) {
    const prices = await stripe.prices.list({
      product,
      active: true,
      limit: 100,
    });
    for (const price of prices.data) {
      if (price.lookup_key && wanted.has(price.lookup_key)) continue;
      console.log(
        `review: active price ${price.id} (${price.lookup_key ?? "no lookup key"}, ${euros(price.unit_amount ?? 0)}) is not in the offers table`,
      );
    }
  }
}

console.log(`Stripe account in ${mode} mode`);
const productIds: string[] = [];
for (const spec of PRODUCTS) {
  const product = await setUpProduct(spec);
  if (product) productIds.push(product.id);
}
await reviewCatalogue(productIds);
console.log(
  done.length === 0
    ? "Nothing to do."
    : apply
      ? `Done: ${done.length} change(s).`
      : `${done.length} change(s) to make: run again with --apply.`,
);
