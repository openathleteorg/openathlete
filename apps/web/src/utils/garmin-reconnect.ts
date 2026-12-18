import type { ConnectedProvider } from '@/api/provider/provider.api';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';

/**
 * What to tell an athlete whose Garmin connection was made through the app
 * the instance is moving away from; null for everyone else.
 */
export function garminReconnectText(
  providers: ConnectedProvider[] | undefined,
): string | null {
  const garmin = providers?.find(
    (account) => account.provider === 'GARMIN' && account.needsReconnect,
  );
  if (!garmin) return null;
  if (!garmin.reconnectBy) return m.garmin_reconnect_text();
  return m.garmin_reconnect_text_until({
    date: new Date(`${garmin.reconnectBy}T00:00:00Z`).toLocaleDateString(
      getLocale(),
      { dateStyle: 'long', timeZone: 'UTC' },
    ),
  });
}
