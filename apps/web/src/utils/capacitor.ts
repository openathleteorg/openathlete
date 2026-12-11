import { Capacitor } from '@capacitor/core';

import type { OnboardingPlatform } from '@openathlete/shared';

import { getSelectedServerUrl } from './mobile-server';

/**
 * Check if the app is running in a Capacitor native environment
 */
export function isCapacitor(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * Check if the app is running on iOS
 */
export function isIOS(): boolean {
  return Capacitor.getPlatform() === 'ios';
}

/**
 * Check if the app is running on Android
 */
export function isAndroid(): boolean {
  return Capacitor.getPlatform() === 'android';
}

/**
 * How this build sells the Supporter subscription:
 * - `stripe`: Stripe checkout, on the web;
 * - `app-store`: in-app purchase, in the iOS app (App Store guideline 3.1.1);
 * - `play-store`: in-app purchase, in the Android app (Google Play Billing),
 *   once the instance says it can check those purchases;
 * - `null`: not at all. Until then the Android app sells nothing and never
 *   points to a payment elsewhere, which lets it give Supporters their
 *   benefits. VITE_DISABLE_PAYMENTS does the same for a web or Android
 *   build.
 */
/** Where the user is: a mobile app, a phone's browser or a computer */
export function onboardingPlatform(): OnboardingPlatform {
  if (isIOS()) return 'IOS';
  if (isAndroid()) return 'ANDROID';
  return window.matchMedia?.('(max-width: 767px)').matches
    ? 'MOBILE_WEB'
    : 'WEB';
}

export type PurchaseChannel = 'stripe' | 'app-store' | 'play-store' | null;

/** A channel that is a store's in-app purchase */
export type StoreChannel = 'app-store' | 'play-store';

const PLAY_STORE_ENABLED_KEY = 'play_store_enabled';

function readPlayStoreEnabled(): boolean {
  try {
    return localStorage.getItem(PLAY_STORE_ENABLED_KEY) === 'true';
  } catch {
    return false;
  }
}

/** What the instance last said; kept across launches, so the app knows at once */
let playStoreEnabled = readPlayStoreEnabled();

/**
 * Records whether the instance can take Google Play purchases
 * (`playStoreEnabled` of the current subscription). The Android app sells
 * only then: an offer that the server could not verify would charge
 * someone for nothing.
 */
export function setPlayStoreEnabled(enabled: boolean): void {
  playStoreEnabled = enabled;
  try {
    localStorage.setItem(PLAY_STORE_ENABLED_KEY, String(enabled));
  } catch {
    // No storage: the answer still holds for this launch
  }
}

export function purchaseChannel(): PurchaseChannel {
  if (isIOS()) return 'app-store';
  if (import.meta.env.VITE_DISABLE_PAYMENTS === 'true') return null;
  if (isAndroid()) return playStoreEnabled ? 'play-store' : null;
  return 'stripe';
}

/** The store this build buys through, when it is one */
export function storeChannel(): StoreChannel | null {
  const channel = purchaseChannel();
  return channel === 'app-store' || channel === 'play-store' ? channel : null;
}

/** Set by the Docker image at container start, see docker/40-api-public-url.sh */
const API_URL_PLACEHOLDER = '__OPENATHLETE_API_BASE_URL__';

/**
 * API URL from index.html. It is read at runtime rather than baked into the
 * hashed (and long-cached) bundles, so changing it on a self-hosted instance
 * reaches browsers that already loaded the app.
 */
function getRuntimeApiBaseUrl(): string | undefined {
  const url = document
    .querySelector<HTMLMetaElement>('meta[name="openathlete-api-base-url"]')
    ?.getAttribute('content');
  // Left as-is when the variable was not set at build time
  if (!url || url.startsWith('%') || url === API_URL_PLACEHOLDER) {
    return undefined;
  }
  return url;
}

/** The server configured for this build, before a native user selects another. */
export function getDefaultApiBaseUrl(): string {
  const runtimeUrl = getRuntimeApiBaseUrl();
  if (runtimeUrl) {
    return runtimeUrl;
  }

  const envUrl = import.meta.env.VITE_API_BASE_URL;

  // If VITE_API_BASE_URL is set (including empty string), use it
  // Empty string means use relative URLs (useful for Docker/Nginx proxy)
  if (envUrl !== undefined && envUrl !== API_URL_PLACEHOLDER) {
    return envUrl;
  }

  if (isCapacitor()) {
    // Try api.openathlete.org first, fallback to openathlete.org
    // You can override this with VITE_API_BASE_URL environment variable
    return 'https://api.openathlete.org';
  }

  return 'http://localhost:3000';
}

/** Get the API base URL, including a user-selected server in native apps. */
export function getApiBaseUrl(): string {
  return getSelectedServerUrl() ?? getDefaultApiBaseUrl();
}
