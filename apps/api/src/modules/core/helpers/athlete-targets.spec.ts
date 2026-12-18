import {
  METRIC_TYPE,
  MISSING_ATHLETE_TARGETS_ERROR,
  TRAINING_ZONE_TYPE,
  missingAthleteTargetsErrorSchema,
} from '@openathlete/shared';

import {
  MissingAthleteTargetsException,
  OWN_SESSION,
  copiedFrom,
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

const sent = { origin: copiedFrom(null) };

describe('resolvePlacements', () => {
  it('resolves what it can and reports the rest without throwing', async () => {
    const prisma = client();
    const { steps, missing } = await resolvePlacements(
      prisma as unknown as Client,
      [
        { athleteId: ANNA, sport: 'RUNNING', steps: [zoneStep], ...sent },
        {
          athleteId: BEN,
          sport: 'RUNNING',
          steps: [zoneStep, powerStep],
          ...sent,
        },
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
        ...sent,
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
      [{ athleteId: ANNA, sport: 'RUNNING', steps: [zoneStep], ...sent }],
    );

    expect(steps[0].targets[0].targetValue).toBe(201);
  });

  it('refuses every athlete at once, listing what each lacks', async () => {
    const prisma = client();
    const refusal = await resolveTargetsOrRefuse(prisma as unknown as Client, [
      {
        athleteId: ANNA,
        sport: 'RUNNING',
        steps: [zoneStep, powerStep],
        ...sent,
      },
      { athleteId: BEN, sport: 'RUNNING', steps: [zoneStep], ...sent },
      {
        athleteId: BEN,
        sport: 'RUNNING',
        steps: [zoneStep, powerStep],
        ...sent,
      },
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
      { athleteId: BEN, sport: 'CYCLING', steps: [powerStep], ...sent },
    ]);

    expect(prisma.athlete.findMany).not.toHaveBeenCalled();
  });
});

describe("the athlete's own session", () => {
  it('keeps a percentage target the athlete has no threshold for', async () => {
    const [steps] = await resolveTargetsOrRefuse(
      client() as unknown as Client,
      [
        {
          athleteId: ANNA,
          sport: 'CYCLING',
          steps: [powerStep],
          origin: OWN_SESSION,
        },
      ],
    );

    expect(steps).toEqual([powerStep]);
  });

  it("resolves zones, and drops another athlete's zone it has no match for", async () => {
    const { steps, missing } = await resolvePlacements(
      client() as unknown as Client,
      [
        {
          athleteId: ANNA,
          sport: 'RUNNING',
          steps: [zoneStep],
          origin: OWN_SESSION,
        },
        {
          athleteId: BEN,
          sport: 'RUNNING',
          steps: [zoneStep],
          origin: OWN_SESSION,
        },
      ],
    );

    expect(steps[0][0].targets[0].targetValue).toBe(201);
    expect(steps[1][0].targets).toEqual([]);
    expect(missing.size).toBe(0);
  });

  it('is a copy onto the same athlete too, never refused', async () => {
    const own = await resolveTargetsOrRefuse(client() as unknown as Client, [
      {
        athleteId: ANNA,
        sport: 'CYCLING',
        steps: [powerStep],
        origin: copiedFrom(ANNA),
      },
    ]);

    expect(own).toEqual([[powerStep]]);
  });

  it('refuses the same workout copied from another athlete', async () => {
    const refusal = await resolveTargetsOrRefuse(
      client() as unknown as Client,
      [
        {
          athleteId: ANNA,
          sport: 'CYCLING',
          steps: [powerStep],
          origin: copiedFrom(BEN),
        },
      ],
    ).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(MissingAthleteTargetsException);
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
