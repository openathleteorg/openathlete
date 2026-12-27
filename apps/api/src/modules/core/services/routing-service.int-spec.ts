import { ConfigService } from '@nestjs/config';

import { type RoutingUse } from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  type RoutingCheck,
  RoutingServiceClient,
} from './routing-service.client';
import { RoutingServiceService } from './routing-service.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

const TOMORROW = new Date(Date.now() + 24 * 3600_000).toISOString();

function checks(
  outcome: RoutingCheck['outcome'],
  remaining: number | null = null,
  resetsAt: string | null = null,
): RoutingCheck[] {
  return (['directions', 'geocoding', 'snapping'] as RoutingUse[]).map(
    (use) => ({
      use,
      outcome,
      limit: remaining === null ? null : 2000,
      remaining,
      resetsAt,
    }),
  );
}

describe('RoutingServiceService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: RoutingServiceService;
  let userId: number;
  let otherId: number;
  const check = jest.fn<Promise<RoutingCheck[]>, [string]>();
  const request = jest.fn();

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    prisma = new PrismaService();
    await prisma.$connect();
    service = new RoutingServiceService(
      prisma,
      { check, request } as unknown as RoutingServiceClient,
      {
        get: () => 'pepper-at-least-32-characters-long-xx',
      } as unknown as ConfigService<never, true>,
    );
  });

  beforeEach(async () => {
    check.mockReset();
    request.mockReset();
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "user" CASCADE');
    const create = (email: string) =>
      prisma.user.create({
        data: { email, firstName: 'A', lastName: 'B', password: 'x' },
      });
    userId = (await create('one@example.com')).userId;
    otherId = (await create('two@example.com')).userId;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('refuses to plan without a key, and gives each user their own', async () => {
    await expect(service.requireKey(userId)).rejects.toThrow(
      'ROUTING_KEY_REQUIRED',
    );
    check.mockResolvedValue(checks('answered', 1999, TOMORROW));

    const saved = await service.save(userId, 'secret-key-1234');

    expect(saved).toMatchObject({ state: 'connected', keyHint: '••••1234' });
    expect(saved.quotas[0]).toEqual({
      use: 'directions',
      limit: 2000,
      remaining: 1999,
      resetsAt: TOMORROW,
    });
    expect(JSON.stringify(saved)).not.toContain('secret-key');
    const row = await prisma.routingCredential.findUniqueOrThrow({
      where: { userId },
    });
    expect(row.encryptedApiKey).not.toContain('secret-key');
    await expect(service.requireKey(userId)).resolves.toBe('secret-key-1234');
    await expect(service.requireKey(otherId)).rejects.toThrow(
      'ROUTING_KEY_REQUIRED',
    );
    expect((await service.status(otherId)).state).toBe('disconnected');
  });

  it('keeps the working key when a new one is refused or unchecked', async () => {
    check.mockResolvedValue(checks('answered', 1999, TOMORROW));
    await service.save(userId, 'secret-key-1234');

    check.mockResolvedValue(checks('rejected'));
    await expect(service.save(userId, 'wrong-key-9999')).rejects.toThrow(
      'ROUTING_KEY_REJECTED',
    );
    check.mockResolvedValue(checks('unavailable'));
    await expect(service.save(userId, 'other-key-8888')).rejects.toThrow(
      'ROUTING_SERVICE_UNAVAILABLE',
    );

    await expect(service.requireKey(userId)).resolves.toBe('secret-key-1234');
  });

  it('accepts a key whose day is used up, and refills it once its time passed', async () => {
    check.mockResolvedValue(checks('exhausted', 0, TOMORROW));
    const saved = await service.save(userId, 'secret-key-1234');
    expect(saved.quotas[0].remaining).toBe(0);

    check.mockResolvedValue(
      checks('answered', 3, new Date(Date.now() - 1000).toISOString()),
    );
    const refreshed = await service.refresh(userId);
    expect(refreshed.quotas[0]).toMatchObject({
      remaining: 2000,
      resetsAt: null,
    });
  });

  it('keeps the last numbers when the service only says to slow down', async () => {
    check.mockResolvedValue(checks('answered', 1500, TOMORROW));
    await service.save(userId, 'secret-key-1234');
    check.mockResolvedValue(checks('busy', 0));

    expect((await service.refresh(userId)).quotas[0].remaining).toBe(1500);
  });

  it('stops planning once the key is refused, until a new one is saved', async () => {
    check.mockResolvedValue(checks('answered', 1999, TOMORROW));
    await service.save(userId, 'secret-key-1234');
    check.mockResolvedValue(checks('rejected'));

    expect((await service.refresh(userId)).state).toBe('key_rejected');
    await expect(service.requireKey(userId)).rejects.toThrow(
      'ROUTING_KEY_REQUIRED',
    );

    check.mockResolvedValue(checks('answered', 1999, TOMORROW));
    expect((await service.save(userId, 'new-key-5678')).state).toBe(
      'connected',
    );
    expect((await service.remove(userId)).state).toBe('disconnected');
    await expect(service.requireKey(userId)).rejects.toThrow(
      'ROUTING_KEY_REQUIRED',
    );
  });

  it('keeps what is left after planning, for the kind asked only', async () => {
    check.mockResolvedValue(checks('answered', 1999, TOMORROW));
    await service.save(userId, 'secret-key-1234');
    const [answered] = checks('answered', 1997, TOMORROW);
    // Answered in another order than counted
    request
      .mockResolvedValueOnce({ check: answered, data: 'a' })
      .mockResolvedValueOnce({
        check: { ...answered, remaining: 1998 },
        data: 'b',
      });

    expect(await service.ask(userId, 'directions', [{}, {}])).toEqual({
      data: ['a', 'b'],
      limit: null,
    });
    request
      .mockResolvedValueOnce({ check: answered, data: 'a' })
      .mockResolvedValueOnce({
        check: { ...checks('busy')[0], retryAfter: 20 },
        data: null,
      });
    expect(await service.ask(userId, 'directions', [{}, {}])).toEqual({
      data: ['a'],
      limit: { per: 'minute', retryAfter: 20 },
    });

    const { quotas } = await service.status(userId);
    expect(quotas.map(({ remaining }) => remaining)).toEqual([
      1997, 1999, 1999,
    ]);
    await expect(service.ask(otherId, 'directions', [{}])).rejects.toThrow(
      'ROUTING_KEY_REQUIRED',
    );
    expect(request).toHaveBeenCalledTimes(4);
  });

  it('tells a used up day from a refused key and a missing way', async () => {
    check.mockResolvedValue(checks('answered', 1999, TOMORROW));
    await service.save(userId, 'secret-key-1234');
    const ask = (outcome: RoutingCheck['outcome'], remaining?: number) => {
      const [answer] = checks(outcome, remaining, TOMORROW);
      request.mockResolvedValue({ check: answer, data: null });
      return service.ask(userId, 'directions', [{}]);
    };

    await expect(ask('refused')).rejects.toThrow('ROUTING_NO_WAY');
    await expect(ask('busy')).rejects.toThrow('ROUTING_TOO_FAST');
    await expect(ask('exhausted', 0)).rejects.toThrow('ROUTING_DAY_USED_UP');
    expect((await service.status(userId)).quotas[0].remaining).toBe(0);
    await expect(ask('rejected')).rejects.toThrow('ROUTING_KEY_REQUIRED');
    expect((await service.status(userId)).state).toBe('key_rejected');
  });
});
