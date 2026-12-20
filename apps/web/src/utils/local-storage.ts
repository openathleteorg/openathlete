export const ACCESS_TOKEN = 'access_token';
export const REFRESH_TOKEN = 'refresh_token';
export const SIDEBAR_OPEN_STATES = 'sidebar_open_states';
export const CURRENT_SPACE = 'current_space';
export const MOBILE_SERVER_URL = 'openathlete_mobile_server_url';
export const PUSH_PROMPT_DISMISSED = 'openathlete_push_prompt_dismissed';
// Bump the version when the list of trackers changes (utils/consent.ts)
export const TRACKING_CONSENT_KEY = 'openathlete-tracking-consent-v2';
export const NATIVE_SSO_ATTEMPT = 'openathlete_native_sso_attempt';
// The colour and base map of the heatmap and tile explorer on this device
export const MAP_APPEARANCE = 'openathlete_map_appearance';

export const getItem = (key: string) => localStorage.getItem(key);
export const setItem = (key: string, value: string) =>
  localStorage.setItem(key, value);
export const removeItem = (key: string) => localStorage.removeItem(key);

// Signing out keeps what belongs to the device rather than the session: the
// server it talks to, the answer to the tracking banner, and the space an
// account works in (it carries its account, so nobody else inherits it), and
// the map look chosen on it
const KEPT_ON_CLEAR = [
  MOBILE_SERVER_URL,
  TRACKING_CONSENT_KEY,
  CURRENT_SPACE,
  MAP_APPEARANCE,
];

export const clear = () => {
  const kept = KEPT_ON_CLEAR.flatMap((key) => {
    const value = localStorage.getItem(key);
    return value === null ? [] : [{ key, value }];
  });
  localStorage.clear();
  for (const { key, value } of kept) localStorage.setItem(key, value);
};
