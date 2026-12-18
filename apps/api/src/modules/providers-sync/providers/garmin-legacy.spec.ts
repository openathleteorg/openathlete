import axios from 'axios';

import { ProviderAccount } from '@openathlete/database';

import {
  GarminProviderService,
  parseGarminNotifications,
} from './garmin.provider.service';

// The FIT SDK is ESM, which Jest cannot load
jest.mock('../../core/helpers/activity-file-parser.service', () => ({
  ActivityFileParserService: class {},
}));

jest.mock('axios', () => {
  const actual = jest.requireActual('axios');
  return {
    __esModule: true,
    ...actual,
    default: {
      ...actual,
      get: jest.fn(),
      post: jest.fn(),
      delete: jest.fn(),
    },
  };
});

const mockedGet = axios.get as jest.Mock;
const mockedPost = axios.post as jest.Mock;
const mockedDelete = axios.delete as jest.Mock;

const TWO_APPS = {
  GARMIN_CLIENT_ID: 'current',
  GARMIN_CLIENT_SECRET: 'current-secret',
  GARMIN_LEGACY_CLIENT_ID: 'former',
  GARMIN_LEGACY_CLIENT_SECRET: 'former-secret',
  GARMIN_LEGACY_UNTIL: '2027-01-31',
  ENABLE_ACTIVITY_IMPORT: true,
  APP_URL: 'https://app.example',
};

const account = (overrides: Partial<ProviderAccount> = {}) =>
  ({
    providerAccountId: 1,
    athleteId: 7,
    provider: 'GARMIN',
    status: 'active',
    externalUserId: 'u1',
    accessToken: 'access',
    refreshToken: 'refresh',
    expiresAt: new Date(Date.now() - 1000),
    oauthClientId: null,
    importActivitiesEnabled: true,
    importMetricsEnabled: true,
    ...overrides,
  }) as ProviderAccount;

function setup(
  accounts: ProviderAccount[],
  env: Record<string, unknown> = TWO_APPS,
) {
  const prisma = {
    providerAccount: {
      findMany: jest.fn().mockResolvedValue(accounts),
      findFirst: jest.fn().mockResolvedValue(accounts[0] ?? null),
      findUnique: jest.fn().mockResolvedValue(accounts[0] ?? null),
      update: jest.fn((args) => ({ ...accounts[0], ...args.data })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn((args) => args.data),
    },
    providerWorkoutExport: {
      findMany: jest.fn().mockResolvedValue([{ externalId: '55' }]),
      deleteMany: jest.fn(),
    },
    lifecycleEmail: { deleteMany: jest.fn() },
    athleteMetric: { upsert: jest.fn((args) => args) },
    $transaction: jest.fn(),
  };
  const config = { get: jest.fn((key: string) => env[key]) };
  const queue = { addGarminNotificationJobs: jest.fn() };
  const service = new GarminProviderService(
    prisma as never,
    config as never,
    queue as never,
    {} as never,
  );
  return { service, prisma, queue };
}

const sentCredentials = () =>
  Object.fromEntries(new URLSearchParams(mockedPost.mock.calls[0][1]));

describe('Garmin with a former app (GARMIN_LEGACY_*)', () => {
  beforeEach(() => {
    mockedGet.mockReset();
    mockedPost.mockReset();
    mockedDelete.mockReset();
    mockedPost.mockResolvedValue({
      data: { access_token: 'fresh', refresh_token: 'next', expires_in: 86400 },
    });
  });

  describe('refreshing a token', () => {
    it("uses the former app's credentials for an account connected through it", async () => {
      const { service } = setup([account()]);
      await service.getValidAccessToken(account());
      expect(sentCredentials()).toMatchObject({
        client_id: 'former',
        client_secret: 'former-secret',
        refresh_token: 'refresh',
      });
    });

    it("uses the current app's for an account connected through it", async () => {
      const connected = account({ oauthClientId: 'current' });
      const { service } = setup([connected]);
      await service.getValidAccessToken(connected);
      expect(sentCredentials()).toMatchObject({
        client_id: 'current',
        client_secret: 'current-secret',
      });
    });

    it('uses the only app there is on an instance that never moved', async () => {
      const { service } = setup([account()], {
        GARMIN_CLIENT_ID: 'current',
        GARMIN_CLIENT_SECRET: 'current-secret',
      });
      await service.getValidAccessToken(account());
      expect(sentCredentials()).toMatchObject({ client_id: 'current' });
    });
  });

  describe('webhooks', () => {
    it('marks the notifications of the former app', () => {
      const body = { dailies: [{ userId: 'u1', callbackURL: 'https://x' }] };
      expect(parseGarminNotifications(body, true)[0].legacy).toBe(true);
      expect(parseGarminNotifications(body)[0].legacy).toBe(false);
    });

    it("a deregistration from the former app leaves the current app's connection alone", async () => {
      const { service, prisma } = setup([]);
      await service.handleWebhook(
        { deregistrations: [{ userId: 'u1' }] },
        true,
      );
      expect(prisma.providerAccount.updateMany.mock.calls[0][0].where).toEqual({
        provider: 'GARMIN',
        externalUserId: 'u1',
        status: 'active',
        OR: [{ oauthClientId: null }, { oauthClientId: { not: 'current' } }],
      });
    });

    it('a deregistration from the current app revokes its own connection only', async () => {
      const { service, prisma } = setup([]);
      await service.handleWebhook({ deregistrations: [{ userId: 'u1' }] });
      expect(
        prisma.providerAccount.updateMany.mock.calls[0][0].where,
      ).toMatchObject({ oauthClientId: 'current' });
    });

    it('permission changes follow the app they come from', async () => {
      const { service, prisma } = setup([]);
      await service.handleWebhook(
        {
          userPermissionsChange: [
            { userId: 'u1', permissions: ['ACTIVITY_EXPORT'] },
          ],
        },
        true,
      );
      expect(
        prisma.providerAccount.updateMany.mock.calls[0][0].where,
      ).toHaveProperty('OR');
    });

    it('filters nothing on an instance that never moved', async () => {
      const { service, prisma } = setup([], { GARMIN_CLIENT_ID: 'current' });
      await service.handleWebhook(
        { deregistrations: [{ userId: 'u1' }] },
        true,
      );
      expect(prisma.providerAccount.updateMany.mock.calls[0][0].where).toEqual({
        provider: 'GARMIN',
        externalUserId: 'u1',
        status: 'active',
      });
    });
  });

  describe('notifications', () => {
    const ping = {
      summaryType: 'dailies',
      userId: 'u1',
      callbackURL: 'https://apis.garmin.com/wellness-api/rest/dailies?token=t',
      entry: {},
    };
    const live = { expiresAt: new Date(Date.now() + 3_600_000) };

    it("answers the former app's ping about a user who moved, without their new token", async () => {
      const moved = account({ ...live, oauthClientId: 'current' });
      const { service, prisma } = setup([moved]);
      mockedGet.mockResolvedValue({ data: [{ summaryId: 's' }] });

      await service.processNotification(
        { ...ping, legacy: true },
        { lastAttempt: false },
      );

      expect(mockedGet.mock.calls[0][1].headers).toEqual({});
      expect(prisma.athleteMetric.upsert).not.toHaveBeenCalled();
    });

    it.each([
      ['former', account(live), true],
      ['current', account({ ...live, oauthClientId: 'current' }), false],
    ])(
      "pulls the %s app's ping with the token of its own connection",
      async (_, connected, legacy) => {
        const { service } = setup([connected]);
        mockedGet.mockResolvedValue({ data: [] });

        await service.processNotification(
          { ...ping, legacy },
          { lastAttempt: false },
        );

        expect(mockedGet.mock.calls[0][1].headers).toEqual({
          Authorization: 'Bearer access',
        });
      },
    );
    it('lets through a ping queued before the apps were told apart', async () => {
      const moved = account({ ...live, oauthClientId: 'current' });
      const { service } = setup([moved]);
      mockedGet.mockResolvedValue({ data: [] });

      await service.processNotification(ping, { lastAttempt: false });

      expect(mockedGet.mock.calls[0][1].headers).toEqual({
        Authorization: 'Bearer access',
      });
    });
  });

  describe('connecting again through the current app', () => {
    it('ends what the former app held, then saves the connection as the current one', async () => {
      const former = account({ expiresAt: new Date(Date.now() + 3_600_000) });
      const { service, prisma } = setup([former]);
      mockedGet.mockImplementation((url: string) =>
        Promise.resolve({
          data: url.endsWith('/id') ? { userId: 'u1' } : ['ACTIVITY_EXPORT'],
        }),
      );
      mockedDelete.mockResolvedValue({ status: 204 });

      await service.connect('code', 'verifier', 7);

      // The new code is exchanged with the current app
      expect(sentCredentials()).toMatchObject({
        client_id: 'current',
        grant_type: 'authorization_code',
      });
      // The former app's workout and registration go, with its own token
      expect(
        mockedDelete.mock.calls.map(([url, options]) => [
          url,
          options.headers.Authorization,
        ]),
      ).toEqual([
        ['https://apis.garmin.com/training-api/workout/v2/55', 'Bearer access'],
        [
          'https://apis.garmin.com/partner-gateway/rest/user/registration',
          'Bearer access',
        ],
      ]);
      expect(prisma.providerWorkoutExport.deleteMany).toHaveBeenCalledWith({
        where: { athleteId: 7, provider: 'GARMIN' },
      });
      expect(
        prisma.providerAccount.update.mock.lastCall?.[0].data,
      ).toMatchObject({
        accessToken: 'fresh',
        oauthClientId: 'current',
        status: 'active',
      });
    });

    it('connects even when the former app cannot be reached', async () => {
      const { service, prisma } = setup([
        account({ expiresAt: new Date(Date.now() + 3_600_000) }),
      ]);
      mockedGet.mockImplementation((url: string) =>
        Promise.resolve({ data: url.endsWith('/id') ? { userId: 'u1' } : [] }),
      );
      mockedDelete.mockRejectedValue(new Error('Garmin is down'));

      await service.connect('code', 'verifier', 7);

      expect(
        prisma.providerAccount.update.mock.lastCall?.[0].data,
      ).toMatchObject({ oauthClientId: 'current' });
    });

    it('reads the permissions again when Garmin is not ready to give them', async () => {
      jest.useFakeTimers();
      try {
        const { service, prisma } = setup([
          account({ oauthClientId: 'current' }),
        ]);
        let reads = 0;
        mockedGet.mockImplementation((url: string) => {
          if (url.endsWith('/id')) {
            return Promise.resolve({ data: { userId: 'u1' } });
          }
          return ++reads === 1
            ? Promise.reject(new Error('Request failed with status code 403'))
            : Promise.resolve({ data: ['ACTIVITY_EXPORT'] });
        });

        const connecting = service.connect('code', 'verifier', 7);
        await jest.advanceTimersByTimeAsync(2000);
        await connecting;

        expect(reads).toBe(2);
        expect(
          prisma.providerAccount.update.mock.lastCall?.[0].data,
        ).toMatchObject({ scopes: 'permissions:ACTIVITY_EXPORT' });
      } finally {
        jest.useRealTimers();
      }
    });

    it('leaves a connection already made through the current app as it is', async () => {
      const { service, prisma } = setup([
        account({ oauthClientId: 'current' }),
      ]);
      mockedGet.mockImplementation((url: string) =>
        Promise.resolve({ data: url.endsWith('/id') ? { userId: 'u1' } : [] }),
      );

      await service.connect('code', 'verifier', 7);

      expect(mockedDelete).not.toHaveBeenCalled();
      expect(prisma.providerWorkoutExport.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe("the former app's last day", () => {
    it('keeps every connection until the day has passed', async () => {
      const { service, prisma } = setup([account()]);
      expect(
        await service.retireLegacyAccounts(new Date('2027-01-31T23:00:00Z')),
      ).toBe(0);
      expect(prisma.providerAccount.findMany).not.toHaveBeenCalled();
    });

    it('then ends the connections still made through it, and only those', async () => {
      const { service, prisma } = setup([account()]);
      const disconnect = jest.spyOn(service, 'disconnect').mockResolvedValue();

      expect(
        await service.retireLegacyAccounts(new Date('2027-02-01T03:40:00Z')),
      ).toBe(1);

      expect(prisma.providerAccount.findMany.mock.calls[0][0].where).toEqual({
        provider: 'GARMIN',
        status: 'active',
        OR: [{ oauthClientId: null }, { oauthClientId: { not: 'current' } }],
      });
      expect(disconnect).toHaveBeenCalledTimes(1);
    });

    it('does nothing without a day, nor in the API container', async () => {
      const noDay = setup([account()], {
        ...TWO_APPS,
        GARMIN_LEGACY_UNTIL: undefined,
      });
      expect(
        await noDay.service.retireLegacyAccounts(new Date('2030-01-01')),
      ).toBe(0);
      const api = setup([account()], {
        ...TWO_APPS,
        ENABLE_ACTIVITY_IMPORT: false,
      });
      expect(
        await api.service.retireLegacyAccounts(new Date('2030-01-01')),
      ).toBe(0);
    });
  });
});
