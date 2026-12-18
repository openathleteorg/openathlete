import { registerPlugin } from '@capacitor/core';

import {
  SignupAttribution,
  externalReferrerHost,
  readAttribution,
  signupAttributionSchema,
} from '@openathlete/shared';

import { isAndroid } from './capacitor';

/**
 * Where a visitor came from, kept in sessionStorage from the first page of
 * the visit until the onboarding sends it to the API. It survives moving
 * between sign-up, OAuth and onboarding, and is gone with the tab.
 */
const STORAGE_KEY = 'openathlete-signup-attribution';

/**
 * Remembers the campaign and referring site of the first page of the visit.
 * The website passes them in the link; a direct link to the app has its own
 * UTM parameters and referrer.
 */
export function captureSignupAttribution(
  location: Pick<Location, 'search' | 'hostname'> = window.location,
  referrer = document.referrer,
) {
  try {
    if (sessionStorage.getItem(STORAGE_KEY)) return;
    const attribution = readAttribution(new URLSearchParams(location.search));
    attribution.referrer ??= externalReferrerHost(
      hostOf(referrer),
      location.hostname,
    );
    if (!attribution.referrer) delete attribution.referrer;
    if (Object.keys(attribution).length === 0) return;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(attribution));
  } catch {
    // Storage can be blocked: the signup then has no attribution
  }
}

/** The host of a URL, or undefined for an empty or invalid one */
export function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname || undefined;
  } catch {
    return undefined;
  }
}

export function readSignupAttribution(): SignupAttribution | null {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (!stored) return null;
    const parsed = signupAttributionSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function forgetSignupAttribution() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to forget
  }
}

/** android/app/src/main/java/org/openathlete/InstallReferrerPlugin.java */
const InstallReferrer = registerPlugin<{
  get(): Promise<{ referrer: string }>;
}>('InstallReferrer');

/**
 * Where the install of the Android app came from: what the Play Store link
 * carried (storeLink), or Play's own `utm_source=google-play&utm_medium=organic`
 * for an install from the store itself. Play keeps it 90 days, so it is read
 * when the signup needs it, not stored. The App Store tells the iOS app
 * nothing.
 */
export async function readInstallAttribution(): Promise<SignupAttribution | null> {
  if (!isAndroid()) return null;
  try {
    const { referrer } = await InstallReferrer.get();
    const attribution = readAttribution(new URLSearchParams(referrer));
    return Object.keys(attribution).length > 0 ? attribution : null;
  } catch {
    // No Play Store on the device, or an app installed from elsewhere
    return null;
  }
}
