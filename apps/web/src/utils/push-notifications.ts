import { UserAPI } from '@/api/user/user.api';
import { clubPath, clubsPath } from '@/routes/paths';
import { PushNotifications } from '@capacitor/push-notifications';

import { PUSH_TOKEN_PATTERN } from '@openathlete/shared';

import { getAccessToken, isValidToken } from './auth';
import { isCapacitor } from './capacitor';
import { ACCESS_TOKEN, getItem } from './local-storage';

let pendingToken: string | null = null;
/** What this device registered with, to forget it when signing out */
let deviceToken: string | null = null;

function decodeToken(token: string): string | null {
  if (/^[0-9A-Fa-f]{64}$/.test(token)) {
    console.error(
      '[PushNotifications] Received APNs token instead of FCM token, ignoring',
    );
    return null;
  }

  // Check if token looks like a valid FCM token (already decoded)
  if ((token.includes(':') || token.includes('-')) && token.length > 50) {
    return token;
  }

  // iOS hands the token over as hex. Nothing sends base64, and trying it
  // first read most hex tokens as base64 garbage, which was then dropped.
  if (/^[0-9A-Fa-f]+$/.test(token) && token.length % 2 === 0) {
    try {
      const hexPairs = token.match(/.{1,2}/g);
      if (hexPairs) {
        const decoded = hexPairs
          .map((hex) => String.fromCharCode(parseInt(hex, 16)))
          .join('');
        if (decoded.includes(':') || decoded.includes('-')) {
          if (decoded.length !== 64) {
            return decoded;
          }
        }
      }
    } catch {
      // If decoding fails, return null
    }
  }

  return null;
}

/**
 * The FCM token, decoded when the native side hands it over as hex or base64.
 * A device token decoded this way gives binary bytes, a NUL among them, that
 * the API refuses: it is dropped here.
 */
export function validateAndDecodeToken(token: string): string | null {
  const decoded = decodeToken(token);
  return decoded && PUSH_TOKEN_PATTERN.test(decoded) ? decoded : null;
}

async function handleFCMToken(token: string): Promise<void> {
  const validatedToken = validateAndDecodeToken(token);

  if (!validatedToken) {
    return;
  }
  deviceToken = validatedToken;

  const accessToken = await getAccessToken();
  if (!accessToken) {
    pendingToken = validatedToken;
    return;
  }

  try {
    await UserAPI.updatePushToken(validatedToken);
    pendingToken = null;
  } catch (error) {
    console.error(
      '[PushNotifications] Failed to update token in backend:',
      error,
    );
    pendingToken = validatedToken;
  }
}

export type PushPermission = 'granted' | 'denied' | 'prompt' | 'unsupported';

let listening = false;

/** Again at each sign-in: the token goes to whoever is signed in now. */
async function register(): Promise<void> {
  if (!listening) {
    listening = true;
    PushNotifications.addListener('registration', async (token) => {
      await handleFCMToken(token.value);
    });
    PushNotifications.addListener('registrationError', (error) => {
      console.error(
        '[PushNotifications] Registration error:',
        JSON.stringify(error),
      );
    });
  }

  await PushNotifications.register();
}

/**
 * Signing out: this device stops receiving the account's notifications, even
 * offline, and the next sign-in registers it again. Call it before the
 * session is cleared.
 */
export function unregisterPushNotifications(): void {
  if (!isCapacitor()) return;
  const accessToken = getItem(ACCESS_TOKEN);
  if (deviceToken && accessToken && isValidToken(accessToken)) {
    UserAPI.removePushToken(deviceToken, accessToken).catch((error) =>
      console.error('[PushNotifications] Failed to remove token:', error),
    );
  }
  deviceToken = null;
  pendingToken = null;
  PushNotifications.unregister().catch((error) =>
    console.error('[PushNotifications] Failed to unregister:', error),
  );
}

function toPermission(receive: string): PushPermission {
  if (receive === 'granted' || receive === 'denied') return receive;
  return 'prompt';
}

export async function getPushPermission(): Promise<PushPermission> {
  if (!isCapacitor()) return 'unsupported';
  const { receive } = await PushNotifications.checkPermissions();
  return toPermission(receive);
}

/**
 * Registers a device that already allows notifications. It never asks: the
 * system prompt is shown once, so it waits for a reason the user can see,
 * through enablePushNotifications.
 */
export async function initializePushNotifications(): Promise<void> {
  try {
    if ((await getPushPermission()) === 'granted') await register();
  } catch (error) {
    console.error('Failed to initialize push notifications:', error);
  }
}

/** Shows the system prompt, from a tap on an explained action. */
export async function enablePushNotifications(): Promise<PushPermission> {
  if (!isCapacitor()) return 'unsupported';
  const { receive } = await PushNotifications.requestPermissions();
  const permission = toPermission(receive);
  if (permission === 'granted') await register();
  return permission;
}

/**
 * Send pending token if user is now authenticated
 * Call this after user authentication
 */
export async function sendPendingTokenIfAny(): Promise<void> {
  if (!pendingToken) {
    return;
  }

  if (!isCapacitor()) {
    return;
  }

  try {
    const accessToken = await getAccessToken();
    if (!accessToken) {
      return;
    }

    // Validate and decode token if it's encoded (hex or base64)
    const validatedToken = validateAndDecodeToken(pendingToken);
    if (!validatedToken) {
      // Invalid token, clear it
      pendingToken = null;
      return;
    }
    await UserAPI.updatePushToken(validatedToken);
    pendingToken = null;
  } catch (error) {
    console.error('[PushNotifications] Failed to send pending token:', error);
  }
}

/** Where a tap on a notification leads, from the data the API sent */
export function pushTapPath(
  data: Record<string, unknown> | undefined,
): string | null {
  const athleteId = Number(data?.athleteId);
  if (data?.type === 'monitoring_alert' && Number.isInteger(athleteId)) {
    // The dashboard opens that athlete's state of the day
    return `/dashboard/coach?readiness=${athleteId}`;
  }
  if (data?.type === 'workout_export_targets_lost') {
    const eventId = Number(data.eventId);
    return Number.isSafeInteger(eventId) && eventId > 0
      ? `/dashboard/calendar?event=${eventId}`
      : null;
  }
  // The Sunday review waits at the top of the athlete's home
  if (data?.type === 'weekly_review') return '/dashboard/today';
  if (data?.type === 'club_session_skipped') {
    // Without a club, the skips span several of the coach's clubs
    const clubId = Number(data.clubId);
    return Number.isInteger(clubId) ? clubPath(clubId) : clubsPath();
  }
  return null;
}

/** Opens the page a tapped notification is about */
export function listenForPushTaps(navigate: (path: string) => void) {
  const listener = PushNotifications.addListener(
    'pushNotificationActionPerformed',
    (action) => {
      const path = pushTapPath(action.notification.data);
      if (path) navigate(path);
    },
  );
  return () => {
    void listener.then((handle) => handle.remove());
  };
}
