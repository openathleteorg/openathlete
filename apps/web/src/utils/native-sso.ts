import { Browser } from '@capacitor/browser';

import { NATIVE_SSO_ATTEMPT } from './local-storage';

/**
 * Single sign-on from the native app (#214).
 *
 * The app opens the API's /auth/oidc in the system browser with a state and
 * a PKCE challenge of its own; the API runs the OpenID Connect exchange as
 * for the web, then sends the browser to org.openathlete://auth/sso with a
 * one-time code and the state in the fragment. The app takes its attempt back
 * once: the state must match, the attempt must be recent, and the verifier it
 * kept is what the API asks for the code, so a code caught by another app on
 * the way is worthless.
 */

/** As long as the API keeps the sign-in state (STATE_TTL_S) */
export const NATIVE_SSO_TTL_MS = 10 * 60 * 1000;

type Attempt = { state: string; verifier: string; expiresAt: number };

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** 32 random bytes: 43 base64url characters, as the API expects */
function randomSecret(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** The PKCE S256 challenge of a verifier (RFC 7636) */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier),
  );
  return base64url(new Uint8Array(digest));
}

/**
 * Starts an attempt and returns what goes into the sign-in URL. A new attempt
 * replaces the last one: only the latest sign-in can come back.
 */
export async function beginNativeSso(
  now = Date.now(),
): Promise<{ appState: string; appChallenge: string }> {
  const attempt: Attempt = {
    state: randomSecret(),
    verifier: randomSecret(),
    expiresAt: now + NATIVE_SSO_TTL_MS,
  };
  // localStorage: iOS may close the app while the browser is in front
  localStorage.setItem(NATIVE_SSO_ATTEMPT, JSON.stringify(attempt));
  return {
    appState: attempt.state,
    appChallenge: await pkceChallenge(attempt.verifier),
  };
}

/**
 * The verifier of the attempt that state belongs to, or null. The attempt is
 * gone afterwards, whatever the answer: a state works once.
 */
export function takeNativeSso(
  state: string | null,
  now = Date.now(),
): string | null {
  const raw = localStorage.getItem(NATIVE_SSO_ATTEMPT);
  localStorage.removeItem(NATIVE_SSO_ATTEMPT);
  if (!raw || !state) return null;
  let attempt: Partial<Attempt>;
  try {
    attempt = JSON.parse(raw) as Partial<Attempt>;
  } catch {
    return null;
  }
  if (
    typeof attempt.state !== 'string' ||
    typeof attempt.verifier !== 'string' ||
    typeof attempt.expiresAt !== 'number'
  ) {
    return null;
  }
  if (now > attempt.expiresAt || attempt.state !== state) return null;
  return attempt.verifier;
}

/** Opens the provider's sign-in in the system browser */
export async function openNativeSso(url: string): Promise<void> {
  await Browser.open({ url, presentationStyle: 'popover' });
}
