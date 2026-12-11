import { AxiosError, AxiosHeaders } from 'axios';

import {
  StravaProviderService,
  hasStravaWriteScope,
} from './strava.provider.service';

describe('Strava connection and the activity description', () => {
  function setup(existing: object | null) {
    // The stored row, which create and update return whole, as Prisma does
    let row: object = { activityDescriptionEnabled: false, ...existing };
    const saved = (data: object) => {
      row = { ...row, providerAccountId: 9, ...data };
      return row;
    };
    const prisma = {
      athlete: {
        findUnique: jest.fn().mockResolvedValue({ athleteId: 7, user: {} }),
      },
      providerAccount: {
        findFirst: jest.fn().mockResolvedValue(existing),
        create: jest.fn(({ data }) => saved(data)),
        update: jest.fn(({ data }) => saved(data)),
      },
      lifecycleEmail: { deleteMany: jest.fn() },
    };
    const config = {
      get: jest.fn().mockReturnValue(''),
      getOrThrow: jest.fn(),
    };
    const service = new StravaProviderService(
      prisma as never,
      config as never,
      {} as never,
    );
    jest.spyOn(service, 'exchangeCodeForTokens').mockResolvedValue({
      access_token: 'a',
      refresh_token: 'r',
      athlete: { id: 123 },
    } as never);
    return { service, prisma };
  }

  const user = { userId: 1 } as never;

  it('asks Strava for write access', () => {
    const { service } = setup(null);
    expect(service.getAuthorizationUri()).toContain(
      encodeURIComponent('read,activity:read_all,activity:write'),
    );
  });

  it('turns the description on for a new connection that allows it', async () => {
    const { service, prisma } = setup(null);
    const account = await service.connect(
      user,
      'code',
      'read,activity:write,activity:read_all',
    );
    expect(account.scopes).toBe('read,activity:write,activity:read_all');
    expect(account.activityDescriptionEnabled).toBe(true);
    expect(prisma.providerAccount.update).toHaveBeenCalledWith({
      where: { providerAccountId: 9 },
      data: { activityDescriptionEnabled: true },
    });
  });

  it('leaves it off when the user unticked write access', async () => {
    const { service } = setup(null);
    const account = await service.connect(
      user,
      'code',
      'read,activity:read_all',
    );
    expect(account.activityDescriptionEnabled).toBe(false);
  });

  it('leaves it off for an athlete who connected before', async () => {
    const { service, prisma } = setup({
      providerAccountId: 9,
      scopes: 'read,activity:read_all',
      activityDescriptionEnabled: false,
    });
    const account = await service.connect(
      user,
      'code',
      'read,activity:read_all,activity:write',
    );
    // Write access is recorded, so turning it on in Settings works
    expect(account.scopes).toContain('activity:write');
    expect(account.activityDescriptionEnabled).toBe(false);
    expect(prisma.providerAccount.update).toHaveBeenCalledTimes(1);
  });

  it('reads scopes however Strava separates them', () => {
    expect(hasStravaWriteScope('read activity:write')).toBe(true);
    expect(hasStravaWriteScope('read,activity:read_all')).toBe(false);
    expect(hasStravaWriteScope(null)).toBe(false);
  });
});

describe('Strava webhook', () => {
  it('skips an activity deleted before we read it', async () => {
    const account = {
      providerAccountId: 9,
      importActivitiesEnabled: true,
      athlete: { athleteId: 7, user: { userId: 1 } },
    };
    const prisma = {
      providerAccount: { findFirst: jest.fn().mockResolvedValue(account) },
      eventActivity: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const service = new StravaProviderService(
      prisma as never,
      { get: jest.fn().mockReturnValue('') } as never,
      {} as never,
    );
    jest.spyOn(service as never, 'makeAuthenticatedRequest').mockRejectedValue(
      new AxiosError('gone', '404', undefined, undefined, {
        status: 404,
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: {},
      }) as never,
    );

    await expect(
      service.handleWebhook({
        object_id: 123456,
        owner_id: 42,
        aspect_type: 'create',
      }),
    ).resolves.toBeUndefined();
  });

  it('takes the effort rated after the upload, never over the athlete’s own', async () => {
    const account = {
      providerAccountId: 9,
      importActivitiesEnabled: true,
      athlete: { athleteId: 7, user: { userId: 1 } },
    };
    const stored = {
      eventActivityId: 5,
      eventId: 6,
      provider: 'STRAVA',
      rpe: null as number | null,
    };
    const prisma = {
      providerAccount: { findFirst: jest.fn().mockResolvedValue(account) },
      eventActivity: {
        findFirst: jest.fn(() => Promise.resolve(stored)),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const queue = { addActivityProcessingJob: jest.fn() };
    const service = new StravaProviderService(
      prisma as never,
      { get: jest.fn().mockReturnValue('') } as never,
      queue as never,
    );
    jest
      .spyOn(service as never, 'makeAuthenticatedRequest')
      .mockResolvedValue({ id: 123456, perceived_exertion: 7 } as never);
    const update = () =>
      service.handleWebhook({
        object_id: 123456,
        owner_id: 42,
        aspect_type: 'update',
      });

    await update();
    expect(prisma.eventActivity.updateMany).toHaveBeenCalledWith({
      where: { eventActivityId: 5, rpe: null },
      data: { rpe: 0.7 },
    });
    expect(queue.addActivityProcessingJob).toHaveBeenCalledWith(5, 6);

    stored.rpe = 0.4;
    prisma.eventActivity.updateMany.mockClear();
    await update();
    expect(prisma.eventActivity.updateMany).not.toHaveBeenCalled();
  });
});

describe('Strava access token', () => {
  function setup() {
    const prisma = {
      providerAccount: {
        update: jest.fn(({ data }) => ({ providerAccountId: 9, ...data })),
      },
    };
    const service = new StravaProviderService(
      prisma as never,
      { get: jest.fn().mockReturnValue(''), getOrThrow: jest.fn() } as never,
      {} as never,
    );
    const refresh = jest
      .spyOn(service, 'refreshAccessToken')
      .mockResolvedValue({
        access_token: 'fresh',
        refresh_token: 'r2',
        expires_in: 21600,
      });
    return { service, prisma, refresh };
  }
  const account = (expiresAt: Date | null) =>
    ({
      providerAccountId: 9,
      status: 'active',
      accessToken: 'old',
      refreshToken: 'r',
      expiresAt,
    }) as never;

  it('refreshes a token about to expire, and stores its expiry', async () => {
    const { service, prisma, refresh } = setup();
    const soon = new Date(Date.now() + 60_000);

    await expect(service.getValidAccessToken(account(soon))).resolves.toBe(
      'fresh',
    );
    expect(refresh).toHaveBeenCalledWith('r');
    const { expiresAt } = prisma.providerAccount.update.mock.calls[0][0].data;
    expect(expiresAt.getTime()).toBeGreaterThan(Date.now() + 5 * 3600_000);
  });

  it('keeps a token still valid, or one with no known expiry', async () => {
    const { service, refresh } = setup();
    const later = new Date(Date.now() + 3600_000);

    await expect(service.getValidAccessToken(account(later))).resolves.toBe(
      'old',
    );
    await expect(service.getValidAccessToken(account(null))).resolves.toBe(
      'old',
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});
