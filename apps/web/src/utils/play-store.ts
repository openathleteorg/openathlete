import {
  NativePurchases,
  PURCHASE_TYPE,
  type Transaction,
} from '@capgo/native-purchases';

import {
  GOOGLE_SUPPORTER_PRODUCTS,
  GOOGLE_SUPPORTER_SUBSCRIPTION_ID,
} from '@openathlete/shared';

import { PurchaseCancelledError } from './app-store';

const BASE_PLAN_IDS = GOOGLE_SUPPORTER_PRODUCTS.map((item) => item.basePlanId);

/**
 * Google Play's localized price of each Supporter base plan, by base plan
 * id, e.g. "7,99 €". Google Play answers one entry per base plan of the
 * subscription, with the plan in `identifier`; plans not active for the
 * user's country are missing.
 */
export async function supporterPrices(): Promise<Record<string, string>> {
  const { products } = await NativePurchases.getProducts({
    productIdentifiers: [GOOGLE_SUPPORTER_SUBSCRIPTION_ID],
    productType: PURCHASE_TYPE.SUBS,
  });
  const prices: Record<string, string> = {};
  for (const product of products) {
    // An offer of the same base plan (none today) never replaces its price
    if (
      BASE_PLAN_IDS.includes(product.identifier) &&
      !(product.identifier in prices)
    ) {
      prices[product.identifier] = product.priceString;
    }
  }
  return prices;
}

/**
 * Buys a base plan of the Supporter subscription through Google Play
 * Billing and returns the purchase token for the API to read back from
 * Google. The account token ties the purchase, and what Google reports of
 * it, to the user. The purchase is left unacknowledged: the API
 * acknowledges it once it has given the rights, and Google refunds a
 * purchase that never reached it.
 */
export async function buySupporter(
  basePlanId: string,
  accountToken: string,
): Promise<string> {
  let transaction: Transaction;
  try {
    transaction = await NativePurchases.purchaseProduct({
      productIdentifier: GOOGLE_SUPPORTER_SUBSCRIPTION_ID,
      planIdentifier: basePlanId,
      productType: PURCHASE_TYPE.SUBS,
      appAccountToken: accountToken,
      autoAcknowledgePurchases: false,
    });
  } catch (error) {
    // The plugin rejects with this message when the user closes the sheet
    if (error instanceof Error && /cancel/i.test(error.message)) {
      throw new PurchaseCancelledError();
    }
    throw error;
  }
  if (!transaction.purchaseToken) {
    throw new Error('Google Play returned no purchase token');
  }
  return transaction.purchaseToken;
}

/** Purchase tokens of the Supporter subscriptions the Google account still has */
export async function activeSupporterPurchaseTokens(): Promise<string[]> {
  const { purchases } = await NativePurchases.getPurchases({
    productType: PURCHASE_TYPE.SUBS,
  });
  return purchases
    .filter(
      (purchase) =>
        purchase.productIdentifier === GOOGLE_SUPPORTER_SUBSCRIPTION_ID,
    )
    .map((purchase) => purchase.purchaseToken)
    .filter((token): token is string => Boolean(token));
}

/** Opens Google Play's page to change or cancel the subscription */
export function managePlayStoreSubscription(): Promise<void> {
  return NativePurchases.manageSubscriptions();
}
