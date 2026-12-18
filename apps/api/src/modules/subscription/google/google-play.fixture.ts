import { sign } from 'jsonwebtoken';
import { generateKeyPairSync } from 'node:crypto';

import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import {
  GooglePlayService,
  GoogleSubscriptionPurchase,
} from './google-play.service';

const keyPair = () =>
  generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

/** The key of the service account, and the one "Google" signs pushes with */
const serviceAccountKey = keyPair();
const googleKey = keyPair();
const GOOGLE_KEY_ID = 'test-key-1';

export const TEST_PACKAGE_NAME = 'org.openathlete';
export const TEST_RTDN_AUDIENCE =
  'https://api.test/subscription/google/notifications';

export const TEST_SERVICE_ACCOUNT_JSON = JSON.stringify({
  client_email: 'play@test.iam.gserviceaccount.com',
  private_key: serviceAccountKey.privateKey,
});

export function googlePlayConfig(
  overrides: Record<string, string | undefined> = {},
): ConfigService<ApiEnvSchemaType, true> {
  const env: Record<string, string | undefined> = {
    GOOGLE_PLAY_PACKAGE_NAME: TEST_PACKAGE_NAME,
    GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: TEST_SERVICE_ACCOUNT_JSON,
    GOOGLE_PLAY_RTDN_AUDIENCE: TEST_RTDN_AUDIENCE,
    APP_URL: 'https://app.test',
    ...overrides,
  };
  return { get: (key: string) => env[key] } as unknown as ConfigService<
    ApiEnvSchemaType,
    true
  >;
}

/** The bearer token of a Pub/Sub push, as Google signs it */
export function pushAuthorization(
  claims: { aud?: string; iss?: string; exp?: number } = {},
  key = googleKey.privateKey,
): string {
  const now = Math.floor(Date.now() / 1000);
  const token = sign(
    {
      iss: claims.iss ?? 'https://accounts.google.com',
      aud: claims.aud ?? TEST_RTDN_AUDIENCE,
      email: 'pubsub@test.iam.gserviceaccount.com',
      email_verified: true,
      iat: now - 10,
      exp: claims.exp ?? now + 600,
    },
    key,
    { algorithm: 'RS256', keyid: GOOGLE_KEY_ID },
  );
  return `Bearer ${token}`;
}

/** A key Google never published, to forge a push with */
export const forgedPushKey = keyPair().privateKey;

/** The body of a Pub/Sub push carrying a Play notification */
export function pushBody(
  notification: Record<string, unknown>,
  messageId = 'msg-1',
) {
  return {
    message: {
      data: Buffer.from(
        JSON.stringify({
          version: '1.0',
          packageName: TEST_PACKAGE_NAME,
          eventTimeMillis: '1797069600000',
          ...notification,
        }),
      ).toString('base64'),
      messageId,
    },
    subscription: 'projects/test/subscriptions/play',
  };
}

/** A running purchase of a base plan, as subscriptionsv2.get returns it */
export function googlePurchase(
  overrides: Partial<GoogleSubscriptionPurchase> & {
    basePlanId?: string;
    expiryTime?: string;
    autoRenew?: boolean;
  } = {},
): GoogleSubscriptionPurchase {
  const {
    basePlanId = 'year-5000',
    expiryTime = '2027-12-12T10:00:00Z',
    autoRenew = true,
    ...purchase
  } = overrides;
  return {
    subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
    startTime: '2026-12-12T10:00:00Z',
    acknowledgementState: 'ACKNOWLEDGEMENT_STATE_PENDING',
    lineItems: [
      {
        productId: 'supporter',
        expiryTime,
        latestSuccessfulOrderId: 'GPA.1234-5678-9012-34567',
        autoRenewingPlan: { autoRenewEnabled: autoRenew },
        offerDetails: { basePlanId },
      },
    ],
    ...purchase,
  };
}

/**
 * GooglePlayService talking to a Google that lives in memory: the purchases
 * it knows, what was acknowledged, and how often it was asked.
 */
export class TestGooglePlayService extends GooglePlayService {
  readonly purchases = new Map<string, GoogleSubscriptionPurchase>();
  readonly acknowledged: string[] = [];
  readonly requests: string[] = [];
  /** HTTP status Google answers every purchase request with, when set */
  failWith: number | null = null;

  protected fetch(url: string, init?: RequestInit): Promise<Response> {
    const { pathname, hostname } = new URL(url);
    this.requests.push(`${init?.method ?? 'GET'} ${hostname}${pathname}`);
    const json = (body: unknown, status = 200) =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
      );

    if (hostname === 'oauth2.googleapis.com') {
      return json({ access_token: 'ya29.test', expires_in: 3600 });
    }
    if (pathname === '/oauth2/v1/certs') {
      return json({ [GOOGLE_KEY_ID]: googleKey.publicKey });
    }
    if (this.failWith) return json({ error: {} }, this.failWith);

    const read = /\/purchases\/subscriptionsv2\/tokens\/([^/]+)$/.exec(
      pathname,
    );
    if (read) {
      const purchase = this.purchases.get(decodeURIComponent(read[1]));
      return purchase ? json(purchase) : json({ error: {} }, 404);
    }
    const acknowledge =
      /\/purchases\/subscriptions\/supporter\/tokens\/([^/]+):acknowledge$/.exec(
        pathname,
      );
    if (acknowledge) {
      const token = decodeURIComponent(acknowledge[1]);
      this.acknowledged.push(token);
      const purchase = this.purchases.get(token);
      if (purchase) {
        purchase.acknowledgementState = 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED';
      }
      return json({});
    }
    return json({ error: {} }, 404);
  }
}
