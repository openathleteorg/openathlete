import { AiInsight } from '@openathlete/database';
import {
  AI_INSIGHT_TIMEOUT_MS,
  AiInsightErrorCode,
  AiInsightKind,
  Feature,
} from '@openathlete/shared';

import { AiInsightService, toAiInsightDto } from './ai-insight.service';
import { digestSince } from './builders/athlete-digest.builder';
import { formatEarlierSessions } from './builders/session-explanation.builder';
import { reviewWeek } from './builders/weekly-review.builder';
import { InsightBuilder } from './insight-builder';

// Jest cannot load Mastra's ESM providers
jest.mock('src/modules/ai', () => ({
  AiService: class {},
  AiModelResolverService: class {},
}));

const DAY = 24 * 3600 * 1000;

const row = (over: Partial<AiInsight> = {}): AiInsight =>
  ({
    aiInsightId: 1,
    kind: 'WEEKLY_REVIEW',
    status: 'READY',
    subjectKey: 'week:2026-12-07',
    input: null,
    result: { headline: 'Good week' },
    errorCode: null,
    errorDetail: null,
    requestedAt: new Date(),
    userId: 7,
    athleteId: 3,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  }) as AiInsight;

describe('reviewWeek', () => {
  // Sunday 13 December 2026
  it('is the week that ends, from Sunday 18:00 local time', () => {
    expect(reviewWeek(new Date('2026-12-13T17:30:00Z'), 'Europe/Paris')).toBe(
      '2026-12-07',
    );
  });

  it('is the week before, until Sunday evening', () => {
    expect(reviewWeek(new Date('2026-12-13T16:30:00Z'), 'Europe/Paris')).toBe(
      '2026-11-30',
    );
    expect(reviewWeek(new Date('2026-12-16T20:00:00Z'), 'Europe/Paris')).toBe(
      '2026-12-07',
    );
  });

  it("follows the athlete's day, not the server's", () => {
    // Monday 07:00 in Auckland is still Sunday 18:00 UTC
    expect(
      reviewWeek(new Date('2026-12-13T18:00:00Z'), 'Pacific/Auckland'),
    ).toBe('2026-12-07');
    expect(reviewWeek(new Date('2026-12-13T18:00:00Z'), 'UTC')).toBe(
      '2026-12-07',
    );
  });
});

describe('digestSince', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const previous = (daysAgo: number) =>
    row({
      result: {
        headline: 'h',
        highlights: [],
        watch: [],
        actions: [],
        since: new Date(now.getTime() - 40 * DAY).toISOString(),
        until: new Date(now.getTime() - daysAgo * DAY).toISOString(),
      },
    });

  it('starts two weeks back the first time', () => {
    expect(digestSince(null, now)).toEqual(new Date(now.getTime() - 14 * DAY));
  });

  it('starts where the previous digest stopped', () => {
    expect(digestSince(previous(10), now)).toEqual(
      new Date(now.getTime() - 10 * DAY),
    );
  });

  it('reads a week at least and four weeks at most', () => {
    expect(digestSince(previous(1), now)).toEqual(
      new Date(now.getTime() - 7 * DAY),
    );
    expect(digestSince(previous(35), now)).toEqual(
      new Date(now.getTime() - 28 * DAY),
    );
  });
});

describe('toAiInsightDto', () => {
  it('tells a job that never answered from one still running', () => {
    const late = row({
      status: 'PENDING',
      result: null,
      requestedAt: new Date(Date.now() - AI_INSIGHT_TIMEOUT_MS - 1000),
    });
    expect(toAiInsightDto(late)).toMatchObject({
      status: 'FAILED',
      errorCode: AiInsightErrorCode.TIMED_OUT,
    });
    expect(
      toAiInsightDto(row({ status: 'PENDING', result: null })).status,
    ).toBe('PENDING');
  });
});

describe('AiInsightService', () => {
  const user = { userId: 7, athlete: { athleteId: 3 } } as never;
  const subject = {
    athleteId: 3,
    subjectKey: 'week:2026-12-07',
    feature: Feature.AI_WEEKLY_REVIEW,
  };

  function setup(stored: AiInsight | null, builder: Partial<InsightBuilder>) {
    const prisma = {
      aiInsight: {
        findUnique: jest.fn().mockResolvedValue(stored),
        upsert: jest
          .fn()
          .mockImplementation(({ update }) =>
            Promise.resolve(row({ ...update, result: null })),
          ),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ userId: 7, language: 'FR', athlete: null }),
      },
    };
    const features = { can: jest.fn().mockResolvedValue(true) };
    const resolver = { resolveForUser: jest.fn().mockResolvedValue({}) };
    const queue = { add: jest.fn() };
    const service = new AiInsightService(
      prisma as never,
      features as never,
      resolver as never,
      queue as never,
      [
        {
          kind: AiInsightKind.WEEKLY_REVIEW,
          subject: jest.fn().mockResolvedValue(subject),
          generate: jest.fn(),
          ...builder,
        },
      ],
    );
    return { service, prisma, features, resolver, queue };
  }
  const dto = { kind: AiInsightKind.WEEKLY_REVIEW } as const;

  it('returns the kept insight without a new call', async () => {
    const { service, queue } = setup(row(), {});
    const insight = await service.request(user, dto);
    expect(insight.status).toBe('READY');
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('writes again when asked, after a failure, or once the subject changed', async () => {
    for (const [stored, request, changedAt] of [
      [row(), { ...dto, refresh: true }, undefined],
      [row({ status: 'FAILED' }), dto, undefined],
      [row({ requestedAt: new Date(Date.now() - DAY) }), dto, new Date()],
    ] as const) {
      const { service, queue } = setup(stored, {
        subject: jest.fn().mockResolvedValue({ ...subject, changedAt }),
      });
      expect((await service.request(user, request)).status).toBe('PENDING');
      expect(queue.add).toHaveBeenCalledTimes(1);
    }
  });

  it('refuses a locked feature before any model call', async () => {
    const { service, features, resolver } = setup(null, {});
    features.can.mockResolvedValue(false);
    await expect(service.request(user, dto)).rejects.toMatchObject({
      status: 403,
    });
    expect(resolver.resolveForUser).not.toHaveBeenCalled();
  });

  it('saves a failure on the insight instead of failing the job', async () => {
    const pending = row({ status: 'PENDING', result: null });
    const { service, prisma } = setup(pending, {
      generate: jest.fn().mockRejectedValue(new Error('boom')),
    });
    const written = await service.run({
      aiInsightId: 1,
      requestedAt: pending.requestedAt.toISOString(),
    });
    expect(written).toBeNull();
    expect(prisma.aiInsight.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'FAILED',
          errorCode: AiInsightErrorCode.UNKNOWN,
        }),
      }),
    );
  });

  it("never draws a coach's tool on the athlete's allowance", async () => {
    const pending = row({ status: 'PENDING', result: null });
    for (const coachPays of [false, true]) {
      const { service, resolver } = setup(pending, { coachPays });
      await service.request(user, { ...dto, refresh: true });
      await service.run({
        aiInsightId: 1,
        requestedAt: pending.requestedAt.toISOString(),
      });
      const athleteIds = resolver.resolveForUser.mock.calls.map(
        ([, , options]: [unknown, unknown, { athleteId?: number }]) =>
          options.athleteId,
      );
      // At the request, then in the job
      expect(athleteIds).toEqual(coachPays ? [undefined, undefined] : [3, 3]);
    }
  });

  it('drops a job a newer request made obsolete', async () => {
    const { service, prisma } = setup(row({ status: 'PENDING' }), {});
    expect(
      await service.run({
        aiInsightId: 1,
        requestedAt: '2020-01-01T00:00:00.000Z',
      }),
    ).toBeNull();
    expect(prisma.aiInsight.updateMany).not.toHaveBeenCalled();
  });
});

describe('formatEarlierSessions', () => {
  it('lists what was planned and how it went, for the progression', () => {
    const text = formatEarlierSessions([
      {
        date: new Date('2026-11-03T06:00:00Z'),
        name: '4 × 6 min threshold',
        structure: '4 × 6 min at threshold\n2 min easy between',
        done: {
          movingTimeSec: 3300,
          distanceM: 11040,
          averageHeartrate: 158.4,
          rpe: 0.7,
          analysis: 'Held to the last repetition.',
        },
      },
      {
        date: new Date('2026-11-10T06:00:00Z'),
        name: '5 × 6 min threshold',
        structure: '5 × 6 min at threshold',
        done: null,
      },
    ]);
    expect(text).toContain(
      '- 2026-11-03 "4 × 6 min threshold": done (55 min, 11 km, avg HR 158, RPE',
    );
    expect(text).toContain('Analysis: Held to the last repetition.');
    expect(text).toContain('    2 min easy between');
    expect(text).toContain('"5 × 6 min threshold": NOT DONE');
    expect(formatEarlierSessions([])).toBe('None.');
  });
});
