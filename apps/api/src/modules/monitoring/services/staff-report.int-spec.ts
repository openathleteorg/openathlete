import { BadRequestException } from '@nestjs/common';

import { PushNotificationService } from 'src/modules/notification/services/push-notification.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { CustomMetricService } from './custom-metric.service';
import { MonitoringEpisodeService } from './monitoring-episode.service';
import { MonitoringService } from './monitoring.service';
import { StaffReportService } from './staff-report.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

/** Monday noon UTC: the report defaults to the week before, 2026-W47 */
const NOW = new Date('2026-11-23T12:00:00Z');
const WAVE = [0, Math.SQRT2, 0, -Math.SQRT2];
const day = (key: string) => new Date(`${key}T00:00:00Z`);
const daysBefore = (key: string, days: number) =>
  new Date(day(key).getTime() - days * 86_400_000);

describe('staff weekly report (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: StaffReportService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new StaffReportService(
      prisma,
      new MonitoringService(
        prisma,
        new CustomMetricService(prisma, {} as FeatureAccessService),
      ),
      new MonitoringEpisodeService(prisma, {} as PushNotificationService),
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
  });

  const person = async (name: string) => {
    const user = await prisma.user.create({
      data: {
        email: `${name}@example.com`,
        password: 'hash',
        firstName: name,
        lastName: 'Test',
        language: 'EN',
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
    return { userId: user.userId, athleteId: user.athlete!.athleteId };
  };

  it('reads the state, what moved and the groups of a past week', async () => {
    const coach = await person('coach');
    const lea = await person('Lea');
    const tom = await person('Tom');
    const stranger = await person('Stranger');
    await prisma.coachAthlete.createMany({
      data: [lea, tom].map(({ athleteId }) => ({
        userId: coach.userId,
        athleteId,
      })),
    });
    // Lea: 60 nights around 60 ms, then two weeks around 40
    await prisma.athleteMetric.createMany({
      data: [
        ...Array.from({ length: 60 }, (_, index) => ({
          athleteId: lea.athleteId,
          type: 'HRV_LAST_NIGHT_AVG' as const,
          date: daysBefore('2026-11-09', index),
          value: 60 * Math.exp(0.08 * WAVE[index % 4]),
        })),
        ...Array.from({ length: 13 }, (_, index) => ({
          athleteId: lea.athleteId,
          type: 'HRV_LAST_NIGHT_AVG' as const,
          date: daysBefore('2026-11-22', index),
          value: 40 + (index % 2),
        })),
        // Tom: 2.3% heavier over the week
        {
          athleteId: tom.athleteId,
          type: 'WEIGHT' as const,
          date: day('2026-11-12'),
          value: 70,
        },
        {
          athleteId: tom.athleteId,
          type: 'WEIGHT' as const,
          date: day('2026-11-21'),
          value: 71.6,
        },
      ],
    });
    await prisma.athleteInjury.create({
      data: {
        athleteId: lea.athleteId,
        location: 'knee',
        painScore: 0.6,
        context: 'running',
        status: 'WORSENING',
        updatedAt: new Date('2026-11-18T09:00:00Z'),
      },
    });
    const questionnaire = await prisma.questionnaire.create({
      data: { title: 'Hooper', coachUserId: coach.userId },
    });
    for (const [date, answeredAt] of [
      ['2026-11-17T07:00:00Z', null],
      ['2026-11-20T07:00:00Z', null],
      ['2026-11-21T07:00:00Z', new Date('2026-11-21T08:00:00Z')],
    ] as const) {
      await prisma.event.create({
        data: {
          name: 'Hooper',
          type: 'QUESTIONNAIRE',
          startDate: new Date(date),
          endDate: new Date(date),
          athleteId: lea.athleteId,
          questionnaire: {
            create: {
              questionnaireId: questionnaire.questionnaireId,
              answeredAt,
            },
          },
        },
      });
    }
    // A group of the coach, and one of someone else
    await prisma.athleteGroup.create({
      data: {
        name: 'Sprint',
        ownerUserId: coach.userId,
        members: { create: [{ athleteId: lea.athleteId }] },
      },
    });
    await prisma.athleteGroup.create({
      data: {
        name: 'Not mine',
        ownerUserId: stranger.userId,
        members: { create: [{ athleteId: tom.athleteId }] },
      },
    });

    const report = await service.build(coach.userId, undefined, NOW);

    expect(report).toMatchObject({
      week: '2026-W47',
      from: '2026-11-16',
      to: '2026-11-22',
      asOf: '2026-11-22',
      counts: { alert: 1, watch: 0, ok: 0, unknown: 1 },
    });
    // The worst first
    expect(report.athletes.map((a) => a.firstName)).toEqual(['Lea', 'Tom']);
    const [first, second] = report.athletes;
    expect(first.level).toBe('alert');
    expect(first.reasons.map((r) => r.kind)).toEqual(['hrv']);
    expect(first.reasons[0].recent).toEqual([]);
    expect(first.moves).toEqual([
      { kind: 'hrv_low' },
      { kind: 'pain', location: 'knee', painScore: 6 },
      { kind: 'questionnaires', answered: 1, total: 3 },
    ]);
    expect(second.level).toBe('unknown');
    expect(second.moves).toEqual([
      { kind: 'weight', change: expect.closeTo(0.0229, 3), from: 70, to: 71.6 },
    ]);
    expect(report.groups).toEqual([
      {
        athleteGroupId: expect.any(Number),
        name: 'Sprint',
        counts: { alert: 1, watch: 0, ok: 0, unknown: 0 },
        athleteIds: [lea.athleteId],
      },
      {
        athleteGroupId: null,
        name: null,
        counts: { alert: 0, watch: 0, ok: 0, unknown: 1 },
        athleteIds: [tom.athleteId],
      },
    ]);

    // An earlier week reads that week: no HRV drop yet, no pain
    const before = await service.build(coach.userId, '2026-W44', NOW);
    expect(before.athletes.find((a) => a.firstName === 'Lea')).toMatchObject({
      level: 'ok',
      moves: [],
    });
  });

  it('refuses a week that does not exist', async () => {
    const coach = await person('coach');
    await expect(service.build(coach.userId, '2026-W99', NOW)).rejects.toThrow(
      BadRequestException,
    );
  });
});
