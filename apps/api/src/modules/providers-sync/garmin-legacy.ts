import { ConfigService } from '@nestjs/config';

import { ConnectorProvider, Prisma } from '@openathlete/database';
import { ApiEnvSchemaType } from '@openathlete/shared';

/**
 * Moving an instance from one Garmin app to another (evaluation key to
 * production key). Garmin ties everything to the app the user authorized:
 * tokens are refreshed with its credentials only, it sends its own
 * notifications, deregistrations and permission changes, and the workouts it
 * created are closed to the other app. So the former app's credentials
 * (GARMIN_LEGACY_*) keep serving the accounts connected through it, until
 * each user connects again. `provider_account.oauth_client_id` tells them
 * apart: the current client id once connected through the current app.
 *
 * Without GARMIN_LEGACY_*, nothing here applies. Remove this file and its
 * callers once the former app is retired.
 */
type Config = ConfigService<ApiEnvSchemaType, true>;

export function garminLegacyClient(
  config: Config,
): { clientId: string; clientSecret: string } | null {
  const clientId = config.get('GARMIN_LEGACY_CLIENT_ID');
  const clientSecret = config.get('GARMIN_LEGACY_CLIENT_SECRET');
  return clientId && clientSecret && clientId !== config.get('GARMIN_CLIENT_ID')
    ? { clientId, clientSecret }
    : null;
}

/** Whether this account's tokens belong to the former Garmin app */
export function isGarminLegacyAccount(
  account: { provider: ConnectorProvider; oauthClientId: string | null },
  config: Config,
): boolean {
  return (
    account.provider === ConnectorProvider.GARMIN &&
    garminLegacyClient(config) !== null &&
    account.oauthClientId !== config.get('GARMIN_CLIENT_ID')
  );
}

/** The accounts one of the two apps speaks about; all of them without a former app */
export function garminAccountsOfApp(
  config: Config,
  legacy: boolean,
): Prisma.ProviderAccountWhereInput {
  if (!garminLegacyClient(config)) return {};
  const current = config.get('GARMIN_CLIENT_ID');
  return legacy
    ? { OR: [{ oauthClientId: null }, { oauthClientId: { not: current } }] }
    : { oauthClientId: current };
}

/** Last day the former app works (YYYY-MM-DD), when one is announced */
export function garminLegacyUntil(config: Config): string | null {
  return garminLegacyClient(config)
    ? (config.get('GARMIN_LEGACY_UNTIL') ?? null)
    : null;
}

/** Garmin's endpoint URLs of the former app carry this segment after the secret */
export const GARMIN_LEGACY_WEBHOOK_SEGMENT = 'legacy';
