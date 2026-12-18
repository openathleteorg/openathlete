/**
 * Creates the Google Play subscription the Android app sells, with a base
 * plan per Supporter tier and interval (month-500 ... year-12000), from the
 * offers table. Idempotent: run it again after a change of the table.
 *
 * It only ever adds: a base plan that exists is left as it is, prices
 * included, so that an adjustment made in the Play Console is never
 * undone; a price that differs from the table is reported. New base plans
 * are priced in euros for France, VAT included, and converted by Google for
 * every other country, then activated.
 *
 * Run it yourself, with the key of a service account that may manage the
 * app's products in the Play Console:
 *
 *   pnpm shared build
 *   GOOGLE_PLAY_SERVICE_ACCOUNT_JSON=/path/to/key.json node scripts/google-play/setup-products.ts
 *   GOOGLE_PLAY_SERVICE_ACCOUNT_JSON=/path/to/key.json node scripts/google-play/setup-products.ts --apply
 *
 * Without --apply it only says what it would do. The key is the JSON itself
 * or the path of its file; GOOGLE_PLAY_PACKAGE_NAME defaults to the app's.
 * The Play Console lets subscriptions be created only once a build with
 * Google Play Billing has been uploaded. Node 22.18 or later runs the
 * TypeScript as is.
 *
 * API: https://developers.google.com/android-publisher/api-ref/rest/v3/monetization.subscriptions
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

// The offers table and the JWT library are dependencies of the API
const require = createRequire(
  join(import.meta.dirname, "../../apps/api/package.json"),
);
const { sign } = require("jsonwebtoken");
const shared = require("@openathlete/shared");

const apply = process.argv.includes("--apply");
const packageName =
  process.env.GOOGLE_PLAY_PACKAGE_NAME || shared.ANDROID_APP_PACKAGE_NAME;
const rawKey = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
if (!rawKey) {
  console.error(
    "Set GOOGLE_PLAY_SERVICE_ACCOUNT_JSON (the key of the service account, as JSON or as the path of its file)",
  );
  process.exit(1);
}
const account = JSON.parse(
  rawKey.trim().startsWith("{") ? rawKey : readFileSync(rawKey, "utf8"),
) as { client_email?: string; private_key?: string };
if (!account.client_email || !account.private_key) {
  console.error("The key has no client_email or private_key");
  process.exit(1);
}

// Overridden by the script's own test only
const TOKEN_URL =
  process.env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token";
const API =
  (process.env.ANDROID_PUBLISHER_URL ??
    "https://androidpublisher.googleapis.com/androidpublisher/v3") +
  `/applications/${encodeURIComponent(packageName)}`;

/** French VAT, inside the prices of the offers table */
const VAT_RATE = 0.2;
const PRODUCT_ID: string = shared.GOOGLE_SUPPORTER_SUBSCRIPTION_ID;

interface Money {
  currencyCode: string;
  units?: string;
  nanos?: number;
}
interface BasePlan {
  basePlanId: string;
  state?: string;
  autoRenewingBasePlanType?: { billingPeriodDuration: string };
  regionalConfigs?: {
    regionCode: string;
    newSubscriberAvailability?: boolean;
    price?: Money;
  }[];
}
interface Subscription {
  productId: string;
  basePlans?: BasePlan[];
}

const done: string[] = [];
const say = (line: string) => {
  done.push(line);
  console.log(`${apply ? "" : "[dry run] "}${line}`);
};

const money = (cents: number): Money => ({
  currencyCode: "EUR",
  units: String(Math.trunc(cents / 100)),
  nanos: (cents % 100) * 10_000_000,
});
const cents = (price: Money | undefined) =>
  price
    ? Number(price.units ?? 0) * 100 + Math.round((price.nanos ?? 0) / 1e7)
    : null;
const euros = (value: number) => `${value / 100} €`;

async function accessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const assertion = sign(
    {
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/androidpublisher",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 600,
    },
    account.private_key,
    { algorithm: "RS256" },
  );
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }).toString(),
  });
  if (!response.ok) {
    throw new Error(`Google refused the key: HTTP ${response.status}`);
  }
  return ((await response.json()) as { access_token: string }).access_token;
}

const token = await accessToken();

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T | null> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 404 && method === "GET") return null;
  if (!response.ok) {
    // Google explains what it refused: worth reading
    const detail = (await response.text()).slice(0, 600);
    throw new Error(`${method} ${path}: HTTP ${response.status}\n${detail}`);
  }
  return (await response.json()) as T;
}

/**
 * A new base plan: the tier's price in France, VAT included, and for every
 * other country what Google converts the price before tax into.
 */
async function newBasePlan(product: {
  basePlanId: string;
  interval: string;
  amountCents: number;
}): Promise<{ basePlan: BasePlan; regionsVersion: string }> {
  const converted = await call<{
    convertedRegionPrices: Record<string, { price: Money }>;
    convertedOtherRegionsPrice: { usdPrice: Money; eurPrice: Money };
    regionVersion: { version: string };
  }>("POST", "/pricing:convertRegionPrices", {
    price: money(Math.round(product.amountCents / (1 + VAT_RATE))),
  });
  if (!converted) throw new Error("Google converted no price");
  const regionalConfigs = Object.entries(converted.convertedRegionPrices).map(
    ([regionCode, { price }]) => ({
      regionCode,
      newSubscriberAvailability: true,
      // France pays the price of the offers table, to the cent
      price: regionCode === "FR" ? money(product.amountCents) : price,
    }),
  );
  if (!regionalConfigs.some((config) => config.regionCode === "FR")) {
    regionalConfigs.push({
      regionCode: "FR",
      newSubscriberAvailability: true,
      price: money(product.amountCents),
    });
  }
  return {
    regionsVersion: converted.regionVersion.version,
    basePlan: {
      basePlanId: product.basePlanId,
      autoRenewingBasePlanType: {
        billingPeriodDuration:
          product.interval === shared.BillingInterval.YEAR ? "P1Y" : "P1M",
        // Google's defaults, written out: resubscribing from Google Play is
        // allowed, and a change of plan is charged at the next billing date
        gracePeriodDuration: "P7D",
        resubscribeState: "RESUBSCRIBE_STATE_ACTIVE",
        prorationMode:
          "SUBSCRIPTION_PRORATION_MODE_CHARGE_ON_NEXT_BILLING_DATE",
      } as BasePlan["autoRenewingBasePlanType"],
      regionalConfigs,
      otherRegionsConfig: {
        ...converted.convertedOtherRegionsPrice,
        newSubscriberAvailability: true,
      },
    } as BasePlan,
  };
}

const LISTINGS = [
  {
    languageCode: "en-US",
    title: "Supporter",
    benefits: [
      "AI included, no key of your own",
      "The Lab and new features a month early",
      "Funds an independent, ad-free project",
    ],
    description:
      "Supports OpenAthlete, an open-source training platform with no ads and no investors.",
  },
  {
    languageCode: "fr-FR",
    title: "Supporter",
    benefits: [
      "L'IA incluse, sans clé à fournir",
      "Le Labo et les nouveautés un mois avant",
      "Finance un projet indépendant, sans pub",
    ],
    description:
      "Soutient OpenAthlete, une plateforme d'entraînement open source, sans pub ni investisseur.",
  },
];

console.log(`Google Play app ${packageName}, subscription "${PRODUCT_ID}"`);
const wanted: { basePlanId: string; interval: string; amountCents: number }[] =
  shared.GOOGLE_SUPPORTER_PRODUCTS;
const existing = await call<Subscription>(
  "GET",
  `/subscriptions/${PRODUCT_ID}`,
);
const known = new Map(
  (existing?.basePlans ?? []).map((plan) => [plan.basePlanId, plan]),
);

const toCreate: BasePlan[] = [];
let regionsVersion: string | null = null;
for (const product of wanted) {
  const current = known.get(product.basePlanId);
  if (!current) {
    say(
      `create base plan ${product.basePlanId}: ${euros(product.amountCents)} a ${product.interval} in France, converted elsewhere`,
    );
    const created = await newBasePlan(product);
    toCreate.push(created.basePlan);
    regionsVersion = created.regionsVersion;
    continue;
  }
  const french = cents(
    current.regionalConfigs?.find((config) => config.regionCode === "FR")
      ?.price,
  );
  console.log(
    french === product.amountCents
      ? `base plan ${product.basePlanId} is up to date (${current.state})`
      : `review: base plan ${product.basePlanId} is ${french === null ? "not sold" : euros(french)} in France, the offers table says ${euros(product.amountCents)}. Left as it is: change it in the Play Console.`,
  );
}
for (const plan of known.values()) {
  if (!wanted.some((product) => product.basePlanId === plan.basePlanId)) {
    console.log(
      `review: base plan ${plan.basePlanId} (${plan.state}) is not in the offers table. Left as it is.`,
    );
  }
}

if (toCreate.length > 0 && apply) {
  const version = `regionsVersion.version=${encodeURIComponent(regionsVersion ?? "")}`;
  if (!existing) {
    await call("POST", `/subscriptions?productId=${PRODUCT_ID}&${version}`, {
      packageName,
      productId: PRODUCT_ID,
      listings: LISTINGS,
      basePlans: toCreate,
    });
  } else {
    await call(
      "PATCH",
      `/subscriptions/${PRODUCT_ID}?updateMask=basePlans&${version}`,
      {
        packageName,
        productId: PRODUCT_ID,
        basePlans: [...(existing.basePlans ?? []), ...toCreate],
      },
    );
  }
}
if (!existing) say(`create subscription "${PRODUCT_ID}" with its listings`);

// A base plan is created as a draft: nobody can buy it until it is activated
const drafts = [
  ...toCreate.map((plan) => plan.basePlanId),
  ...[...known.values()]
    .filter(
      (plan) =>
        plan.state === "DRAFT" &&
        wanted.some((product) => product.basePlanId === plan.basePlanId),
    )
    .map((plan) => plan.basePlanId),
];
for (const basePlanId of drafts) {
  say(`activate base plan ${basePlanId}`);
  if (apply) {
    await call(
      "POST",
      `/subscriptions/${PRODUCT_ID}/basePlans/${basePlanId}:activate`,
      {},
    );
  }
}

console.log(
  done.length === 0
    ? "Nothing to do."
    : apply
      ? `Done: ${done.length} change(s).`
      : `${done.length} change(s) to make: run again with --apply.`,
);
