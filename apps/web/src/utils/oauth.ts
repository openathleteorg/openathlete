import { Browser } from '@capacitor/browser';

import type { ConnectorProvider } from '@openathlete/shared';

import { isCapacitor } from './capacitor';
import { NATIVE_OAUTH_STATE, withNativeOAuthState } from './native-oauth';

/** Where the state of a connection waits for the provider's redirect */
export const oauthStateKey = (provider: ConnectorProvider | string) =>
  `oauth_state_${provider}`;

/**
 * Those whose redirect is checked against the state sent with the consent
 * page, so that nobody can finish a connection they did not start. The others
 * (Garmin, COROS) are held by their PKCE verifier.
 */
export const STATE_PROVIDERS: readonly string[] = [
  'STRAVA',
  'SUUNTO',
  'POLAR',
  'CONCEPT2',
];
export const CONCEPT2_IMPORT_INTENT_KEY = 'oauth_import_CONCEPT2';

/**
 * Open a provider's consent page: in the in-app browser in the native apps,
 * from which the web callback page sends the code back to the app (see
 * native-oauth.ts), in the same tab on the web.
 */
export async function openOAuthUrl(
  url: string,
  provider: ConnectorProvider,
): Promise<void> {
  if (STATE_PROVIDERS.includes(provider)) {
    const nonce = Array.from(
      crypto.getRandomValues(new Uint8Array(32)),
      (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
    const state = `${isCapacitor() ? `${NATIVE_OAUTH_STATE}.` : ''}${nonce}`;
    localStorage.setItem(oauthStateKey(provider), state);
    const uri = new URL(url);
    uri.searchParams.set('state', state);
    url = uri.toString();
  }
  if (isCapacitor()) {
    await Browser.open({
      url: withNativeOAuthState(url),
      windowName: '_self',
      presentationStyle: 'popover',
    });
  } else {
    // Use window.open for web
    window.open(url, '_self')?.focus();
  }
}

/**
 * Close the OAuth browser if it's open
 */
export async function closeOAuthBrowser(): Promise<void> {
  if (isCapacitor()) {
    await Browser.close();
  }
}

/**
 * Set before Strava's consent page when the user turns the activity
 * description on, read back on the OAuth callback to finish the job.
 */
export const ENABLE_DESCRIPTION_AFTER_OAUTH_KEY =
  'oauth_enable_activity_description_STRAVA';
