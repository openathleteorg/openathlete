import {
  METRIC_TYPE,
  MISSING_ATHLETE_TARGETS_ERROR,
  TRAINING_ZONE_TYPE,
  missingAthleteTargetsErrorSchema,
} from '@openathlete/shared';

import {
  MissingAthleteTargetsException,
  describeMissingTargets,
  resolvePlacements,
  resolveTargetsOrRefuse,
} from './athlete-targets';

const COACH = 1;
const ANNA = 2;
const BEN = 3;

const zones = [
  { trainingZoneId: 101, athleteId: COACH, name: 'Endurance' },
  { trainingZoneId: 201, athleteId: ANNA, name: 'Endurance' },
  { trainingZoneId: 301, athleteId: BEN, name: 'Easy' },
].map((zone) => ({
  ...zone,
  type: 'HEARTRATE',
  index: 1,
  values: [{ sports: [] }],
}));

const client = () => ({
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
  athleteMetric: {
    findMany: jest.fn(async () => [{ athleteId: BEN, type: 'FTP_CYCLING' }]),
  },
  athlete: {
    findMany: jest.fn(async () => [
      { athleteId: ANNA, user: { firstName: 'Anna', lastName: 'A' } },
      { athleteId: BEN, user: { firstName: 'Ben', lastName: 'B' } },
    ]),
  },
});
type Client = Parameters<typeof resolveTargetsOrRefuse>[0];

const zoneStep = {
  targets: [
    {
      targetType: 'ZONE',
      targetValue: 101,
      zoneReference: { type: 'HEARTRATE', name: 'Endurance' },
    },
  ],
};
const powerStep = {
  targets: [
    { targetType: 'POWER', targetValue: 0.9, metricType: 'FTP_CYCLING' },
  ],
};

describe('resolvePlacements', () => {
  it('resolves what it can and reports the rest without throwing', async () => {
    const prisma = client();
    const { steps, missing } = await resolvePlacements(
      prisma as unknown as Client,
      [
        { athleteId: ANNA, sport: 'RUNNING', steps: [zoneStep] },
        { athleteId: BEN, sport: 'RUNNING', steps: [zoneStep, powerStep] },
      ],
    );

    expect(steps[0][0].targets[0].targetValue).toBe(201);
    expect(steps[1][0].targets[0].targetValue).toBe(101);
    expect([...missing]).toEqual([
      [BEN, [{ kind: 'zone', zoneType: 'HEARTRATE', name: 'Endurance' }]],
    ]);
    expect(prisma.athlete.findMany).not.toHaveBeenCalled();
  });

  it('loads zones and metrics once for every placement', async () => {
    const prisma = client();
    await resolvePlacements(
      prisma as unknown as Client,
      [ANNA, BEN, ANNA].map((athleteId) => ({
        athleteId,
        sport: 'CYCLING',
        steps: [zoneStep, powerStep],
      })),
    );

    expect(prisma.trainingZone.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.athleteMetric.findMany).toHaveBeenCalledTimes(1);
  });
});

describe('resolveTargetsOrRefuse', () => {
  it('returns each placement resolved for its athlete', async () => {
    const [steps] = await resolveTargetsOrRefuse(
      client() as unknown as Client,
      [{ athleteId: ANNA, sport: 'RUNNING', steps: [zoneStep] }],
    );

    expect(steps[0].targets[0].targetValue).toBe(201);
  });

  it('refuses every athlete at once, listing what each lacks', async () => {
    const prisma = client();
    const refusal = await resolveTargetsOrRefuse(prisma as unknown as Client, [
      { athleteId: ANNA, sport: 'RUNNING', steps: [zoneStep, powerStep] },
      { athleteId: BEN, sport: 'RUNNING', steps: [zoneStep] },
      { athleteId: BEN, sport: 'RUNNING', steps: [zoneStep, powerStep] },
    ]).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(MissingAthleteTargetsException);
    const exception = refusal as MissingAthleteTargetsException;
    expect(exception.getStatus()).toBe(422);
    expect(exception.getResponse()).toMatchObject({
      statusCode: 422,
      code: MISSING_ATHLETE_TARGETS_ERROR,
      athletes: [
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
          missing: [{ kind: 'zone', zoneType: 'HEARTRATE', name: 'Endurance' }],
        },
      ],
    });
    expect(
      missingAthleteTargetsErrorSchema.safeParse(exception.getResponse())
        .success,
    ).toBe(true);
    expect(prisma.trainingZone.findMany).toHaveBeenCalledTimes(2);
  });

  it('reads no names when nothing is missing', async () => {
    const prisma = client();
    await resolveTargetsOrRefuse(prisma as unknown as Client, [
      { athleteId: BEN, sport: 'CYCLING', steps: [powerStep] },
    ]);

    expect(prisma.athlete.findMany).not.toHaveBeenCalled();
  });
});

describe('describeMissingTargets', () => {
  it('names each athlete and what they lack, for a model or a tool', () => {
    expect(
      describeMissingTargets([
        {
          athleteId: ANNA,
          firstName: 'Anna',
          lastName: 'A',
          missing: [
            { kind: 'metric', metricType: METRIC_TYPE.FTP_CYCLING },
            {
              kind: 'zone',
              zoneType: TRAINING_ZONE_TYPE.HEARTRATE,
              name: 'Endurance',
            },
            { kind: 'zone', zoneType: null, name: null },
          ],
        },
      ]),
    ).toBe(
      'Nothing was written. Anna A (athlete 2) lacks: metric FTP_CYCLING, HEARTRATE zone "Endurance", a zone that no longer exists.',
    );
  });
});
