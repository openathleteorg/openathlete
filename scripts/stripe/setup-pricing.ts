/**
 * Creates or updates the Stripe products and prices of the offers on sale,
 * with stable lookup keys the API finds them by (supporter_800_month,
 * supporter_5000_once, coach_1200_month...), and the MIGRATION promotion
 * code of the Coach plans. Idempotent: run it again after a change of the
 * offers table.
 *
 * Prices are VAT included (tax_behavior: inclusive), except Organisation's,
 * sold to businesses before VAT (exclusive), in euros with a dollar amount
 * in currency_options. A price's amount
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
  /** The same price in dollars, in the price's currency_options */
  usdCents?: number;
}

interface ProductSpec {
  /** metadata.openathlete_offer, how the script finds the product again */
  offer: string;
  name: string;
  prices: PriceSpec[];
  /** Before VAT (businesses); VAT included otherwise */
  taxBehavior?: "inclusive" | "exclusive";
}

/** What the script reads of a Stripe price */
interface ListedPrice {
  id: string;
  lookup_key: string;
  active: boolean;
  unit_amount: number;
  currency: string;
  type: string;
  recurring?: { interval: string } | null;
  tax_behavior: string;
  product: string;
  currency_options?: Record<
    string,
    { unit_amount: number; tax_behavior: string }
  >;
}

/** Stripe refuses more lookup keys than this in one request */
const LOOKUP_KEYS_MAX = 10;

/**
 * The offers sold through Stripe: to a user, and for Club to a club. No
 * description: Stripe shows it in one language only, under the price, while
 * the sentence under the button (custom_text, from the API) says what is
 * bought in the language of the account.
 */
const PRODUCTS: ProductSpec[] = [
  {
    offer: shared.Offer.SUPPORTER,
    name: "OpenAthlete Supporter",
    prices: shared.stripePricesOf(shared.Offer.SUPPORTER),
  },
  {
    offer: shared.Offer.COACH,
    name: "OpenAthlete Coach",
    prices: shared.stripePricesOf(shared.Offer.COACH),
  },
  {
    offer: shared.Offer.COACH_PRO,
    name: "OpenAthlete Coach Pro",
    prices: shared.stripePricesOf(shared.Offer.COACH_PRO),
  },
  {
    offer: shared.Offer.CLUB,
    name: "OpenAthlete Club",
    prices: shared.stripePricesOf(shared.Offer.CLUB),
  },
  {
    offer: shared.Offer.ORGANISATION,
    name: "OpenAthlete Organisation",
    taxBehavior: "exclusive",
    prices: shared.ORGANISATION_TIERS.flatMap(
      (tier: {
        maxAthletes: number;
        prices: Record<"eur" | "usd", Record<string, number>>;
      }) =>
        shared.ORGANISATION_BILLINGS.map((billing: string) => ({
          lookupKey: shared.organisationLookupKey(tier.maxAthletes, billing),
          interval: billing === "yearly" ? "year" : "month",
          amountCents: tier.prices.eur[billing],
          usdCents: tier.prices.usd[billing],
        })),
    ),
  },
];

/**
 * The gesture to coaches who come from another platform: half price for
 * the first year, on the Coach plans only. There is no public code: each
 * coach who writes gets a personal one-time code on this coupon
 * (`openathlete migration-code <email>`). A public code made by an earlier
 * run of this script is deactivated.
 */
const MIGRATION = {
  couponId: "openathlete-migration",
  /** The public code of earlier runs, deactivated */
  retiredCode: "MIGRATION",
  name: "Migration: -50% the first year",
  percentOff: 50,
  months: 12,
  offers: [shared.Offer.COACH, shared.Offer.COACH_PRO] as string[],
};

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
const describe = (price: PriceSpec) => {
  const amount = price.usdCents
    ? `${euros(price.amountCents)} / ${price.usdCents / 100} $`
    : euros(price.amountCents);
  return price.interval === "once"
    ? `${amount} once`
    : `${amount} a ${price.interval}`;
};

/**
 * The product of an offer, by its metadata. Listed, not searched: Stripe's
 * search lags by up to a minute, so a second run right after the first
 * would not see the products it just made and would create them again.
 */
async function findProduct(offer: string) {
  for await (const product of stripe.products.list({ limit: 100 })) {
    if (product.metadata?.openathlete_offer === offer) return product;
  }
  return null;
}

async function setUpProduct(spec: ProductSpec) {
  let product = await findProduct(spec.offer);
  if (!product) {
    say(`create product "${spec.name}"`);
    if (apply) {
      product = await stripe.products.create({
        name: spec.name,
        tax_code: "txcd_10103001", // Software as a service, business use
        metadata: { openathlete_offer: spec.offer },
      });
    }
  } else if (
    product.name !== spec.name ||
    // An empty description, which Stripe reads back as null
    Boolean(product.description) ||
    !product.active
  ) {
    say(`update product "${spec.name}" (${product.id})`);
    if (apply) {
      product = await stripe.products.update(product.id, {
        name: spec.name,
        description: "",
        active: true,
      });
    }
  } else {
    console.log(`product "${spec.name}" is up to date (${product.id})`);
  }

  // Ten lookup keys a request at most, which stripe-mock does not enforce
  const existing: { data: ListedPrice[] } = { data: [] };
  for (let i = 0; i < spec.prices.length; i += LOOKUP_KEYS_MAX) {
    const page = await stripe.prices.list({
      lookup_keys: spec.prices
        .slice(i, i + LOOKUP_KEYS_MAX)
        .map((price) => price.lookupKey),
      // The dollar amount is only listed when asked for
      expand: ["data.currency_options"],
      limit: 100,
    });
    existing.data.push(...page.data);
  }
  const taxBehavior = spec.taxBehavior ?? "inclusive";
  for (const price of spec.prices) {
    const current = existing.data.find(
      (item) => item.lookup_key === price.lookupKey,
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
      current.tax_behavior === taxBehavior &&
      (price.usdCents === undefined ||
        (current.currency_options?.usd?.unit_amount === price.usdCents &&
          current.currency_options?.usd?.tax_behavior === taxBehavior)) &&
      current.product === product?.id;
    if (matches) {
      console.log(`price ${price.lookupKey} is up to date (${current.id})`);
      continue;
    }
    say(
      `${current ? "replace" : "create"} price ${price.lookupKey}: ${describe(price)}, ${taxBehavior === "inclusive" ? "VAT included" : "before VAT"}`,
    );
    if (!apply || !product) continue;
    await stripe.prices.create({
      product: product.id,
      currency: "eur",
      unit_amount: price.amountCents,
      ...(price.interval !== "once" && {
        recurring: { interval: price.interval },
      }),
      tax_behavior: taxBehavior,
      ...(price.usdCents !== undefined && {
        currency_options: {
          usd: { unit_amount: price.usdCents, tax_behavior: taxBehavior },
        },
      }),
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

/**
 * The migration coupon, without a public code. Stripe lets neither the
 * discount nor the products of a coupon change: one that differs is
 * reported, never replaced, since subscriptions may be running on it.
 */
async function setUpMigrationOffer(productIdOf: Map<string, string>) {
  const products = MIGRATION.offers
    .map((offer) => productIdOf.get(offer))
    .filter((id): id is string => Boolean(id));
  // In a dry run before the products exist there is nothing to restrict to
  const ready = products.length === MIGRATION.offers.length;

  let coupon = await stripe.coupons
    .retrieve(MIGRATION.couponId, { expand: ["applies_to"] })
    .catch((error: { code?: string }) => {
      if (error.code === "resource_missing") return null;
      throw error;
    });
  if (!coupon) {
    say(
      `create coupon ${MIGRATION.couponId}: -${MIGRATION.percentOff}% for ${MIGRATION.months} months, on ${MIGRATION.offers.join(" and ")}`,
    );
    if (apply && ready) {
      coupon = await stripe.coupons.create({
        id: MIGRATION.couponId,
        name: MIGRATION.name,
        percent_off: MIGRATION.percentOff,
        duration: "repeating",
        duration_in_months: MIGRATION.months,
        applies_to: { products },
      });
    }
  } else {
    const restricted: string[] = coupon.applies_to?.products ?? [];
    const same =
      coupon.valid &&
      coupon.percent_off === MIGRATION.percentOff &&
      coupon.duration === "repeating" &&
      coupon.duration_in_months === MIGRATION.months &&
      ready &&
      restricted.length === products.length &&
      products.every((id) => restricted.includes(id));
    console.log(
      same
        ? `coupon ${MIGRATION.couponId} is up to date`
        : `review: coupon ${MIGRATION.couponId} differs from the script (discount, duration or products) and Stripe cannot change it: archive it by hand and run again`,
    );
  }

  // A code anyone could type would become the price of the first year
  const codes = await stripe.promotionCodes.list({
    code: MIGRATION.retiredCode,
    active: true,
    limit: 10,
  });
  if (codes.data.length === 0) {
    console.log(`no public promotion code ${MIGRATION.retiredCode}`);
  }
  for (const code of codes.data) {
    say(`deactivate public promotion code ${MIGRATION.retiredCode} (${code.id})`);
    if (apply) {
      await stripe.promotionCodes.update(code.id, { active: false });
    }
  }
}

console.log(`Stripe account in ${mode} mode`);
const productIds: string[] = [];
const productIdOf = new Map<string, string>();
for (const spec of PRODUCTS) {
  const product = await setUpProduct(spec);
  if (product) {
    productIds.push(product.id);
    productIdOf.set(spec.offer, product.id);
  }
}
await setUpMigrationOffer(productIdOf);
await reviewCatalogue(productIds);
console.log(
  done.length === 0
    ? "Nothing to do."
    : apply
      ? `Done: ${done.length} change(s).`
      : `${done.length} change(s) to make: run again with --apply.`,
);
