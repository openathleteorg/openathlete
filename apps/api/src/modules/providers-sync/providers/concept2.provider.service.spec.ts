import axios from 'axios';

import { BadGatewayException } from '@nestjs/common';

import { Concept2ProviderService } from './concept2.provider.service';

jest.mock('axios');
jest.mock('@garmin/fitsdk', () => ({}));
const http = jest.mocked(axios);

function setup() {
  const config = {
    get: jest.fn(
      (key: string) =>
        ({
          CONCEPT2_CLIENT_ID: 'client',
          CONCEPT2_CLIENT_SECRET: 'secret',
          APP_URL: 'https://app.example.org',
        })[key],
    ),
  };
  const prisma = {
    athlete: {
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        user: { timeZone: 'Europe/Berlin' },
      }),
    },
    providerAccount: {
      updateMany: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(({ data }) => ({ providerAccountId: 7, ...data })),
      update: jest.fn(({ data }) => ({ ...data })),
    },
    eventActivity: { findUnique: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn(),
  };
  const queue = { addActivityImportJobs: jest.fn() };
  const parser = { parseByFileType: jest.fn() };
  return {
    service: new Concept2ProviderService(
      prisma as never,
      config as never,
      queue as never,
      parser as never,
    ),
    prisma,
    queue,
    parser,
  };
}

const tokens = {
  access_token: 'access',
  refresh_token: 'refresh',
  expires_in: 3600,
  token_type: 'Bearer',
};

describe('Concept2 OAuth', () => {
  beforeEach(() => jest.clearAllMocks());

  it('requests only the read scopes', () => {
    const url = new URL(setup().service.getAuthorizationUri());
    expect(url.searchParams.get('scope')).toBe('user:read,results:read');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://app.example.org/auth/callback/concept2',
    );
  });

  it('exchanges the code and stores the Concept2 user with its tokens', async () => {
    const { service, prisma } = setup();
    http.post.mockResolvedValueOnce({ data: tokens });
    http.get.mockResolvedValueOnce({ data: { data: { id: 123 } } });

    await service.connect('code', 8);

    const params = new URLSearchParams(http.post.mock.calls[0][1] as string);
    expect(params.get('scope')).toBe('user:read,results:read');
    expect(params.get('grant_type')).toBe('authorization_code');
    expect(params.get('redirect_uri')).toBe(
      'https://app.example.org/auth/callback/concept2',
    );
    expect(prisma.providerAccount.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          athleteId: 8,
          externalUserId: '123',
          accessToken: 'access',
          refreshToken: 'refresh',
        }),
      }),
    );
  });

  it('refreshes near expiry using the read scopes and stores the rotated token', async () => {
    const { service, prisma } = setup();
    http.post.mockResolvedValueOnce({
      data: { ...tokens, refresh_token: 'rotated' },
    });

    await service.getValidAccessToken({
      providerAccountId: 7,
      athleteId: 8,
      status: 'active',
      accessToken: 'old',
      refreshToken: 'previous',
      expiresAt: new Date(Date.now() + 60_000),
    } as never);

    const params = new URLSearchParams(http.post.mock.calls[0][1] as string);
    expect(params.get('grant_type')).toBe('refresh_token');
    expect(params.get('scope')).toBe('user:read,results:read');
    expect(params.get('refresh_token')).toBe('previous');
    expect(prisma.providerAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ refreshToken: 'rotated' }),
      }),
    );
  });

  it('rejects an incomplete token response rather than storing it', async () => {
    const { service, prisma } = setup();
    http.post.mockResolvedValueOnce({ data: { access_token: 'access' } });
    await expect(service.connect('code', 8)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
    expect(prisma.providerAccount.create).not.toHaveBeenCalled();
  });

  it('queues only the last 31 days across every results page', async () => {
    const { service, queue } = setup();
    const account = {
      providerAccountId: 7,
      athleteId: 8,
      status: 'active',
      accessToken: 'access',
      expiresAt: new Date('2030-01-01'),
    } as never;
    const result = (id: number, date: string) => ({
      id,
      date,
      date_utc: date,
      type: 'skierg',
      distance: 5000,
      time: 12000,
    });

    const recent = result(1, '2026-12-24 12:00:00');
    const old = result(2, '2026-11-20 12:00:00');
    http.get
      .mockResolvedValueOnce({
        data: {
          data: [recent],
          meta: { pagination: { current_page: 1, total_pages: 2 } },
        },
      })
      .mockResolvedValueOnce({ data: { data: recent } })
      .mockResolvedValueOnce({
        data: {
          data: [old],
          meta: { pagination: { current_page: 2, total_pages: 2 } },
        },
      })
      .mockResolvedValueOnce({ data: { data: old } });

    await expect(
      service.queueFullImport(account, {
        since: new Date('2026-11-24T12:00:00Z'),
      }),
    ).resolves.toEqual({ queuedActivities: 1, partial: true });
    expect(queue.addActivityImportJobs).toHaveBeenCalledWith(
      account,
      [
        expect.objectContaining({
          externalId: 'concept2-1',
          sport: 'NORDIC_SKI',
          startDate: new Date('2026-12-24T11:40:00Z'),
          endDate: new Date('2026-12-24T12:00:00Z'),
          duration: 1200,
        }),
      ],
      true,
    );
  });

  it('includes the exact 31-day boundary but excludes an older activity', async () => {
    const { service, queue } = setup();
    const account = {
      providerAccountId: 7,
      athleteId: 8,
      status: 'active',
      accessToken: 'access',
      expiresAt: new Date('2030-01-01'),
    } as never;
    const result = (id: number, date: string) => ({
      id,
      date,
      date_utc: date,
      type: 'rower',
      distance: 1000,
      time: 6000,
    });
    const boundary = result(1, '2026-11-24 10:10:00');
    const older = result(2, '2026-11-24 10:09:59');
    http.get
      .mockResolvedValueOnce({
        data: {
          data: [boundary, older],
        },
      })
      .mockResolvedValueOnce({ data: { data: boundary } })
      .mockResolvedValueOnce({ data: { data: older } });
    await service.queueFullImport(account, {
      since: new Date('2026-11-24T10:00:00Z'),
    });
    expect(queue.addActivityImportJobs).toHaveBeenCalledWith(
      account,
      [expect.objectContaining({ externalId: 'concept2-1' })],
      true,
    );
  });

  it('saves a summary when the result has no FIT recording', async () => {
    const { service, prisma, parser } = setup();
    const tx = {
      event: { create: jest.fn().mockResolvedValue({ eventId: 11 }) },
      eventActivity: {
        create: jest.fn().mockResolvedValue({ eventActivityId: 12 }),
      },
    };
    prisma.$transaction.mockImplementation(async (fn) => fn(tx));
    http.isAxiosError.mockReturnValueOnce(true);
    http.get.mockRejectedValueOnce({ response: { status: 404 } });
    const result = {
      id: 2,
      date: '2026-12-24 12:00:00',
      type: 'rower',
      distance: 5000,
      time: 12000,
    };

    await expect(
      service.importActivity(
        {
          athleteId: 8,
          status: 'active',
          accessToken: 'access',
          expiresAt: new Date('2030-01-01'),
        } as never,
        {
          externalId: 'concept2-2',
          name: 'Concept2 rower',
          startDate: new Date('2026-12-24T11:40:00Z'),
          endDate: new Date('2026-12-24T12:00:00Z'),
          sport: 'ROWING',
          duration: 1200,
          raw: result,
        },
      ),
    ).resolves.toEqual({ activity: { eventActivityId: 12 }, created: true });

    expect(tx.eventActivity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        externalId: 'concept2-2',
        provider: 'CONCEPT2',
        distance: 5000,
        movingTime: 1200,
      }),
    });
    expect(parser.parseByFileType).not.toHaveBeenCalled();
  });

  it('stores the FIT stream and its power and cadence summary', async () => {
    const { service, prisma, parser } = setup();
    const tx = {
      event: { create: jest.fn().mockResolvedValue({ eventId: 11 }) },
      eventActivity: {
        create: jest.fn().mockResolvedValue({ eventActivityId: 12 }),
      },
    };
    prisma.$transaction.mockImplementation(async (fn) => fn(tx));
    http.get.mockResolvedValueOnce({ data: new ArrayBuffer(4) });
    parser.parseByFileType.mockResolvedValueOnce({
      stream: { time: [0, 1], watts: [100, 120] },
      fit: { sessions: [{ avgPower: 110, avgCadence: 24, totalWork: 120000 }] },
    });
    await service.importActivity(
      {
        athleteId: 8,
        status: 'active',
        accessToken: 'access',
        expiresAt: new Date('2030-01-01'),
      } as never,
      {
        externalId: 'concept2-3',
        name: 'Concept2 skierg',
        startDate: new Date('2026-12-24T11:40:00Z'),
        endDate: new Date('2026-12-24T12:00:00Z'),
        sport: 'NORDIC_SKI',
        duration: 1200,
        raw: {
          id: 3,
          date: '2026-12-24 12:00:00',
          type: 'skierg',
          distance: 5000,
          time: 12000,
        },
      },
    );
    expect(tx.eventActivity.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        averageWatts: 110,
        averageCadence: 24,
        kilojoules: 120,
        stream: expect.any(Object),
      }),
    });
  });
});
