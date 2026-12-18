import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';

import {
  TEST_PACKAGE_NAME,
  TestGooglePlayService,
  forgedPushKey,
  googlePlayConfig,
  googlePurchase,
  pushAuthorization,
  pushBody,
} from './google-play.fixture';
import { GooglePlayRequestError } from './google-play.service';

describe('GooglePlayService', () => {
  it('is off unless the package name and a readable key are set', () => {
    expect(new TestGooglePlayService(googlePlayConfig()).enabled).toBe(true);
    expect(
      new TestGooglePlayService(
        googlePlayConfig({ GOOGLE_PLAY_PACKAGE_NAME: undefined }),
      ).enabled,
    ).toBe(false);
    expect(
      new TestGooglePlayService(
        googlePlayConfig({ GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: '' }),
      ).enabled,
    ).toBe(false);
    // Not JSON, not a file either: off, never a crash at boot
    expect(
      new TestGooglePlayService(
        googlePlayConfig({
          GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: '/nowhere/key.json',
        }),
      ).enabled,
    ).toBe(false);
    expect(
      new TestGooglePlayService(
        googlePlayConfig({ GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: '{"a":1}' }),
      ).enabled,
    ).toBe(false);
  });

  it('refuses to call Google when off', async () => {
    const google = new TestGooglePlayService(
      googlePlayConfig({ GOOGLE_PLAY_PACKAGE_NAME: undefined }),
    );

    await expect(google.getSubscription('token')).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(google.requests).toEqual([]);
  });

  it('reads a purchase with the service account, asking for a token once', async () => {
    const google = new TestGooglePlayService(googlePlayConfig());
    google.purchases.set('tok/1', googlePurchase());

    await expect(google.getSubscription('tok/1')).resolves.toMatchObject({
      subscriptionState: 'SUBSCRIPTION_STATE_ACTIVE',
    });
    await google.getSubscription('tok/1');

    expect(google.requests).toEqual([
      'POST oauth2.googleapis.com/token',
      `GET androidpublisher.googleapis.com/androidpublisher/v3/applications/${TEST_PACKAGE_NAME}/purchases/subscriptionsv2/tokens/tok%2F1`,
      `GET androidpublisher.googleapis.com/androidpublisher/v3/applications/${TEST_PACKAGE_NAME}/purchases/subscriptionsv2/tokens/tok%2F1`,
    ]);
  });

  it('says with which status Google refused, never with what it answered', async () => {
    const google = new TestGooglePlayService(googlePlayConfig());

    const error = await google.getSubscription('unknown').catch((e) => e);
    expect(error).toBeInstanceOf(GooglePlayRequestError);
    expect(error.status).toBe(404);
    expect(error.message).not.toContain('unknown');
  });

  it('acknowledges a purchase of the subscription', async () => {
    const google = new TestGooglePlayService(googlePlayConfig());
    google.purchases.set('tok-1', googlePurchase());

    await google.acknowledge('supporter', 'tok-1');

    expect(google.acknowledged).toEqual(['tok-1']);
  });

  describe('a Pub/Sub push', () => {
    const google = () => new TestGooglePlayService(googlePlayConfig());

    it('is accepted when Google signed it for our audience', async () => {
      await expect(
        google().verifyPush(pushAuthorization()),
      ).resolves.toBeUndefined();
    });

    it('is refused without a token, for another audience, expired or forged', async () => {
      await expect(google().verifyPush(undefined)).rejects.toThrow(
        UnauthorizedException,
      );
      await expect(
        google().verifyPush(pushAuthorization({ aud: 'https://else.test' })),
      ).rejects.toThrow(UnauthorizedException);
      await expect(
        google().verifyPush(pushAuthorization({ exp: 1_000 })),
      ).rejects.toThrow(UnauthorizedException);
      await expect(
        google().verifyPush(pushAuthorization({ iss: 'https://evil.test' })),
      ).rejects.toThrow(UnauthorizedException);
      // Signed, but not by a key Google publishes
      await expect(
        google().verifyPush(pushAuthorization({}, forgedPushKey)),
      ).rejects.toThrow(UnauthorizedException);
      await expect(google().verifyPush('Bearer not-a-token')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('is refused while notifications have no audience set', async () => {
      const off = new TestGooglePlayService(
        googlePlayConfig({ GOOGLE_PLAY_RTDN_AUDIENCE: undefined }),
      );
      await expect(off.verifyPush(pushAuthorization())).rejects.toThrow(
        ServiceUnavailableException,
      );
    });

    it('carries a notification of this app, or nothing of ours', () => {
      const service = google();
      const body = pushBody({
        subscriptionNotification: {
          notificationType: 2,
          purchaseToken: 'tok-1',
          subscriptionId: 'supporter',
        },
      });
      expect(
        service.readNotification(body.message.data)?.subscriptionNotification,
      ).toMatchObject({ notificationType: 2, purchaseToken: 'tok-1' });
      expect(
        service.readNotification(
          pushBody({ packageName: 'com.someone.else' }).message.data,
        ),
      ).toBeNull();
      expect(service.readNotification('bm90IGpzb24=')).toBeNull();
    });
  });
});
