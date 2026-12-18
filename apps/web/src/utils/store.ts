import {
  BillingInterval,
  appleProductFor,
  googleProductFor,
} from '@openathlete/shared';

import * as appStore from './app-store';
import type { StoreChannel } from './capacitor';
import * as playStore from './play-store';

/**
 * What the Supporter offer needs of a store, whichever it is: the products
 * it sells, their prices as the store writes them, and its own pages. The
 * app never shows a price of the offers table where a store sells.
 */

/** Name of the store in analytics events */
export const STORE_EVENT_NAME: Record<StoreChannel, string> = {
  'app-store': 'app_store',
  'play-store': 'play_store',
};

/**
 * The store's product for a tier and interval: an App Store product id, or
 * a Google Play base plan. Null when the store does not sell that tier.
 */
export function storeProductId(
  store: StoreChannel,
  interval: BillingInterval,
  amountCents: number,
): string | null {
  return store === 'app-store'
    ? (appleProductFor(interval, amountCents)?.productId ?? null)
    : (googleProductFor(interval, amountCents)?.basePlanId ?? null);
}

/** The store's localized prices, by product (see storeProductId) */
export function storePrices(
  store: StoreChannel,
): Promise<Record<string, string>> {
  return store === 'app-store'
    ? appStore.supporterPrices()
    : playStore.supporterPrices();
}

/** Opens the store's page to change or cancel the subscription */
export function manageStoreSubscription(store: StoreChannel): Promise<void> {
  return store === 'app-store'
    ? appStore.manageAppStoreSubscription()
    : playStore.managePlayStoreSubscription();
}

/** The terms of use the store's offer links, in its own words */
export const STORE_TERMS_URL: Record<StoreChannel, string> = {
  'app-store':
    'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/',
  'play-store': 'https://play.google.com/about/play-terms/',
};
