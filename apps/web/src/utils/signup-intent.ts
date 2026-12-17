/**
 * What a website button asked the signup to lead to (`?start=…` on the
 * first page of the visit), kept for the tab until the onboarding uses it.
 */
const STORAGE_KEY = 'openathlete-signup-intent';
const INTENTS = ['migration-help', 'coach'] as const;
export type SignupIntent = (typeof INTENTS)[number];

export function captureSignupIntent(search = window.location.search) {
  try {
    const intent = new URLSearchParams(search).get('start');
    if (INTENTS.includes(intent as SignupIntent)) {
      sessionStorage.setItem(STORAGE_KEY, intent as SignupIntent);
    }
  } catch {
    // Storage can be blocked: the onboarding then starts as usual
  }
}

/** The intent, once: reading it forgets it */
export function takeSignupIntent(): SignupIntent | null {
  try {
    const intent = sessionStorage.getItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    return INTENTS.includes(intent as SignupIntent)
      ? (intent as SignupIntent)
      : null;
  } catch {
    return null;
  }
}
