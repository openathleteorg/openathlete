import { MissingAthleteTargetsException } from '../helpers/athlete-targets';
import { EventBatchService } from './event-batch.service';

const ANNA = 2;
const BEN = 3;

const steps = [
  {
    targets: [
      {
        targetType: 'ZONE',
        targetValue: 101,
        zoneReference: { type: 'HEARTRATE', name: 'Threshold' },
      },
    ],
  },
  {
    targets: [
      { targetType: 'POWER', targetValue: 0.9, metricType: 'FTP_CYCLING' },
    ],
  },
];

// Their imports reach ESM-only packages Jest cannot load
jest.mock('./event.service', () => ({ EventService: class {} }));
jest.mock('./event-bulk.service', () => ({ EventBulkService: class {} }));
jest.mock('../helpers/template-library', () => ({
  requireLibraryItem: jest.fn(async () => undefined),
}));
jest.mock('./event-copy', () => ({
  ...jest.requireActual('./event-copy'),
  stepsOf: jest.fn(() => steps),
}));

const zone = (trainingZoneId: number, athleteId: number, name: string) => ({
  trainingZoneId,
  athleteId,
  name,
  type: 'HEARTRATE',
  index: 1,
  values: [{ sports: [] }],
});

function fakePrisma() {
  const zones = [
    zone(101, 1, 'Threshold'),
    zone(201, ANNA, 'Threshold'),
    zone(301, BEN, 'Easy'),
  ];
  const people = [
    { athleteId: ANNA, user: { firstName: 'Anna', lastName: 'A' } },
    { athleteId: BEN, user: { firstName: 'Ben', lastName: 'B' } },
  ];
  return {
    eventTemplate: {
      findUnique: jest.fn(async () => ({
        event: {
          eventId: 1,
          type: 'TRAINING',
          startDate: new Date('2026-12-01T17:00:00Z'),
          endDate: new Date('2026-12-01T18:00:00Z'),
          athlete: null,
          training: { sport: 'CYCLING', workout: {} },
        },
      })),
    },
    athlete: {
      findMany: jest.fn(async () =>
        people.map((p) => ({ ...p, user: { ...p.user, timeZone: 'UTC' } })),
      ),
    },
    trainingZone: {
      findMany: jest.fn(
        async ({
          where,
        }: {
          where: {
            athleteId?: { in: number[] };
            trainingZoneId?: { in: number[] };
          };
        }) =>
          zones.filter(
            (z) =>
              (!where.trainingZoneId ||
                where.trainingZoneId.in.includes(z.trainingZoneId)) &&
              (!where.athleteId || where.athleteId.in.includes(z.athleteId)),
          ),
      ),
    },
    // Ben has an FTP, Anna none
    athleteMetric: {
      findMany: jest.fn(async () => [{ athleteId: BEN, type: 'FTP_CYCLING' }]),
    },
    event: { create: jest.fn() },
    $transaction: jest.fn(),
  };
}

const service = (prisma: ReturnType<typeof fakePrisma>) =>
  new EventBatchService(
    prisma as never,
    { getFor: async () => ({ can: () => true }) } as never,
    {} as never,
    {} as never,
  );

const dto = {
  source: { kind: 'template' as const, eventTemplateId: 1 },
  athleteIds: [ANNA, BEN],
  date: '2026-12-07',
  timeZone: 'UTC',
};
const coach = { userId: 1 } as never;

describe('EventBatchService', () => {
  it('refuses the whole plan when an athlete lacks a target, writing nothing', async () => {
    const prisma = fakePrisma();

    const refusal = await service(prisma)
      .plan(coach, dto)
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(MissingAthleteTargetsException);
    expect((refusal as MissingAthleteTargetsException).athletes).toEqual([
      {
        athleteId: ANNA,
        firstName: 'Anna',
        lastName: 'A',
        missing: [{ kind: 'metric', metricType: 'FTP_CYCLING' }],
      },
      {
        athleteId: BEN,
        firstName: 'Ben',
        lastName: 'B',
        missing: [{ kind: 'zone', zoneType: 'HEARTRATE', name: 'Threshold' }],
      },
    ]);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.event.create).not.toHaveBeenCalled();
  });
});
