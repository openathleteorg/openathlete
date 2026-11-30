import {
  TargetContext,
  ZoneForMatching,
  ZoneForResolution,
  equivalentZones,
  loadTargetContext,
  remapZoneTargets,
  remapZonesForAthlete,
  resolveTargets,
  resolveTargetsForAthlete,
  zoneTargetIds,
} from './workout-zones';

const COACH = 1;
const ATHLETE = 2;

const zone = (
  trainingZoneId: number,
  athleteId: number,
  index: number,
  type: ZoneForMatching['type'] = 'HEARTRATE',
  sports: ZoneForMatching['values'][number]['sports'] = [],
): ZoneForMatching => ({
  trainingZoneId,
  athleteId,
  type,
  index,
  values: [{ sports }],
});

// Five heart rate zones each, and two power zones for the athlete only
const ZONES: ZoneForMatching[] = [
  ...[0, 1, 2, 3, 4].map((index) => zone(100 + index, COACH, index)),
  ...[0, 1, 2, 3, 4].map((index) => zone(200 + index, ATHLETE, index)),
  zone(300, ATHLETE, 0, 'POWER'),
  zone(301, ATHLETE, 1, 'POWER'),
];

const zoneTarget = (targetValue: number) => ({
  targetType: 'ZONE',
  targetValue,
  targetMin: null,
  targetMax: null,
});

const steps = [
  { stepType: 'WARMUP', targets: [zoneTarget(100)] },
  {
    stepType: 'REPEAT',
    targets: [],
    repeatBlock: {
      repetitions: 4,
      childSteps: [
        {
          stepType: 'INTERVAL_ACTIVE',
          targets: [zoneTarget(103), { targetType: 'PACE', targetValue: 4 }],
        },
      ],
    },
  },
  { stepType: 'COOLDOWN', childSteps: [{ targets: [zoneTarget(101)] }] },
];

describe('zoneTargetIds', () => {
  it('collects the zones of every step, repeats and child steps included', () => {
    expect(zoneTargetIds(steps).sort()).toEqual([100, 101, 103]);
  });

  it('ignores other targets and empty zone targets', () => {
    expect(
      zoneTargetIds([
        {
          targets: [
            { targetType: 'PACE', targetValue: 4 },
            { targetType: 'ZONE', targetValue: null },
          ],
        },
      ]),
    ).toEqual([]);
  });
});

describe('equivalentZones', () => {
  it("maps a zone to the athlete's zone at the same position", () => {
    expect(equivalentZones([101, 104], ZONES, ATHLETE, 'RUNNING')).toEqual(
      new Map([
        [101, 201],
        [104, 204],
      ]),
    );
  });

  it("keeps the athlete's own zones", () => {
    expect(equivalentZones([202], ZONES, ATHLETE, 'RUNNING').get(202)).toBe(
      202,
    );
  });

  it('maps unknown ids, default zones and missing positions to null', () => {
    // The coach's third power zone: the athlete has two
    const coachPower = [0, 1, 2].map((index) =>
      zone(108 + index, COACH, index, 'POWER'),
    );
    expect(
      equivalentZones([-2, 999, 110], [...ZONES, ...coachPower], ATHLETE, null),
    ).toEqual(
      new Map([
        [-2, null],
        [999, null],
        [110, null],
      ]),
    );
  });

  it("ranks zones among the session sport's zones", () => {
    // The coach splits heart rate zones by sport; the athlete shares theirs
    const split = [
      zone(10, COACH, 0, 'HEARTRATE', ['CYCLING']),
      zone(11, COACH, 1, 'HEARTRATE', ['CYCLING']),
      zone(12, COACH, 2, 'HEARTRATE', ['RUNNING']),
      zone(13, COACH, 3, 'HEARTRATE', ['RUNNING']),
      zone(20, ATHLETE, 0, 'HEARTRATE', []),
      zone(21, ATHLETE, 1, 'HEARTRATE', []),
    ];
    expect(equivalentZones([13], split, ATHLETE, 'RUNNING').get(13)).toBe(21);
    // Without a sport, the rank among all zones of the type
    expect(equivalentZones([11], split, ATHLETE, null).get(11)).toBe(21);
  });
});

describe('remapZoneTargets', () => {
  it('rewrites zone ids and drops zones without an equivalent', () => {
    const mapping = new Map([
      [100, 200],
      [103, null],
      [101, 201],
    ]);
    const remapped = remapZoneTargets(steps, mapping);

    expect(zoneTargetIds(remapped).sort()).toEqual([200, 201]);
    expect(remapped[1].repeatBlock?.childSteps[0].targets).toEqual([
      { targetType: 'PACE', targetValue: 4 },
    ]);
    expect(remapped[1].repeatBlock?.repetitions).toBe(4);
    // The source is left as it was
    expect(zoneTargetIds(steps).sort()).toEqual([100, 101, 103]);
  });
});

describe('with the database', () => {
  const prisma = (zones: ZoneForMatching[]) => ({
    trainingZone: {
      findMany: jest.fn(
        async ({
          where,
        }: {
          where: {
            athleteId?: number | { in: number[] };
            trainingZoneId?: { in: number[] };
          };
        }) =>
          zones.filter(
            (z) =>
              (where.trainingZoneId === undefined ||
                where.trainingZoneId.in.includes(z.trainingZoneId)) &&
              (where.athleteId === undefined ||
                (typeof where.athleteId === 'number'
                  ? z.athleteId === where.athleteId
                  : where.athleteId.in.includes(z.athleteId))),
          ),
      ),
    },
  });
  type Client = Parameters<typeof remapZonesForAthlete>[0];
  const remap = (steps: object[], client = prisma(ZONES)) =>
    remapZonesForAthlete(
      client as unknown as Client,
      ATHLETE,
      'RUNNING',
      steps,
    );

  it("keeps the athlete's own zones", async () => {
    const remapped = await remap([{ targets: [zoneTarget(201)] }]);
    expect(zoneTargetIds(remapped)).toEqual([201]);
  });

  it('drops default zones and unknown ids, and keeps the step', async () => {
    const remapped = await remap([
      {
        stepType: 'STEADY',
        targets: [
          zoneTarget(-1),
          zoneTarget(999),
          { targetType: 'PACE', targetValue: 4 },
        ],
      },
    ]);
    expect(remapped).toEqual([
      { stepType: 'STEADY', targets: [{ targetType: 'PACE', targetValue: 4 }] },
    ]);
  });

  it('skips the query without zone targets', async () => {
    const client = prisma(ZONES);
    await remap([{ targets: [{ targetType: 'OPEN' }] }], client);
    expect(client.trainingZone.findMany).not.toHaveBeenCalled();
  });

  it("keeps the lower zone of a range, remapped to the athlete's", async () => {
    // An AI warm-up "from the coach's zone 2 to their zone 3"
    const remapped = await remap([
      {
        stepType: 'WARMUP',
        targets: [
          {
            targetType: 'ZONE',
            targetValue: null,
            targetMin: 101,
            targetMax: 102,
          },
        ],
      },
    ]);
    expect(remapped).toEqual([
      {
        stepType: 'WARMUP',
        targets: [
          {
            targetType: 'ZONE',
            targetValue: 201,
            targetMin: null,
            targetMax: null,
          },
        ],
      },
    ]);
  });

  it("remaps a coach's workout to the athlete's zones", async () => {
    const remapped = await remapZonesForAthlete(
      prisma(ZONES) as unknown as Client,
      ATHLETE,
      'RUNNING',
      steps,
    );
    expect(zoneTargetIds(remapped).sort()).toEqual([200, 201, 203]);
  });
});

describe('resolveTargets', () => {
  const OTHER = 3;
  const named = (
    trainingZoneId: number,
    athleteId: number,
    index: number,
    name: string,
    type: ZoneForMatching['type'] = 'HEARTRATE',
    sports: ZoneForMatching['values'][number]['sports'] = [],
  ): ZoneForResolution => ({
    ...zone(trainingZoneId, athleteId, index, type, sports),
    name,
  });

  // The athlete orders their zones differently: names, not ranks, match
  const zones: ZoneForResolution[] = [
    named(100, COACH, 0, 'Recovery'),
    named(101, COACH, 1, 'Endurance'),
    named(102, COACH, 2, 'Threshold'),
    named(200, ATHLETE, 0, 'Recovery'),
    named(201, ATHLETE, 1, 'Aerobic'),
    named(202, ATHLETE, 2, '  ENDURANCE '),
    named(203, ATHLETE, 3, 'Threshold'),
    named(300, ATHLETE, 0, 'Endurance', 'POWER'),
  ];
  const context = (
    metrics: Record<number, string[]> = {},
    extra: ZoneForResolution[] = [],
  ): TargetContext => ({
    zones: [...zones, ...extra],
    metrics: new Map(
      Object.entries(metrics).map(([id, types]) => [
        Number(id),
        new Set(types),
      ]),
    ),
  });
  const ref = (name: string, type = 'HEARTRATE') => ({ type, name });
  const zoneTo = (targetValue: number, zoneReference?: object | null) => ({
    targetType: 'ZONE',
    targetValue,
    targetMin: null,
    targetMax: null,
    ...(zoneReference !== undefined ? { zoneReference } : {}),
  });
  const targetsOf = (steps: { targets?: unknown[] | null }[]) =>
    steps[0].targets;

  it("finds the athlete's zone of the same name, case and spaces aside", () => {
    const resolved = resolveTargets(
      [{ targets: [zoneTo(101, ref('endurance'))] }],
      context(),
      ATHLETE,
      'RUNNING',
    );

    expect(resolved.missing).toEqual([]);
    expect(targetsOf(resolved.steps)).toEqual([zoneTo(202, ref('ENDURANCE'))]);
  });

  it('matches only zones of the same type', () => {
    const resolved = resolveTargets(
      [{ targets: [zoneTo(101, ref('Endurance', 'POWER'))] }],
      context(),
      ATHLETE,
      'RUNNING',
    );

    expect(targetsOf(resolved.steps)).toEqual([
      zoneTo(300, ref('Endurance', 'POWER')),
    ]);
  });

  it("matches among the zones of the session's sport, lowest index first", () => {
    const split = [
      named(400, OTHER, 0, 'Tempo', 'HEARTRATE', ['CYCLING']),
      named(401, OTHER, 3, 'Tempo', 'HEARTRATE', ['RUNNING']),
      named(402, OTHER, 1, 'tempo', 'HEARTRATE', ['RUNNING']),
    ];
    const resolve = (sport: string) =>
      resolveTargets(
        [{ targets: [zoneTo(101, ref('Tempo'))] }],
        context({}, split),
        OTHER,
        sport,
      ).steps;

    expect(targetsOf(resolve('RUNNING'))).toEqual([zoneTo(402, ref('tempo'))]);
    expect(targetsOf(resolve('CYCLING'))).toEqual([zoneTo(400, ref('Tempo'))]);
  });

  it('reports a zone name the athlete does not have, in every step', () => {
    const resolved = resolveTargets(
      [
        { targets: [zoneTo(102, ref('VO2max'))] },
        {
          repeatBlock: {
            childSteps: [{ targets: [zoneTo(102, ref('vo2max'))] }],
          },
        },
      ],
      context(),
      ATHLETE,
      'RUNNING',
    );

    expect(resolved.missing).toEqual([
      { kind: 'zone', zoneType: 'HEARTRATE', name: 'VO2max' },
    ]);
  });

  it("keeps the athlete's own zone and refreshes its name", () => {
    const resolved = resolveTargets(
      [{ targets: [zoneTo(201, ref('Old name'))] }],
      context(),
      ATHLETE,
      'RUNNING',
    );

    expect(resolved.missing).toEqual([]);
    expect(targetsOf(resolved.steps)).toEqual([zoneTo(201, ref('Aerobic'))]);
  });

  it('falls back to the rank without a reference, and records the name', () => {
    const resolved = resolveTargets(
      [{ targets: [zoneTo(101, null)] }],
      context(),
      ATHLETE,
      'RUNNING',
    );

    expect(resolved.missing).toEqual([]);
    expect(targetsOf(resolved.steps)).toEqual([zoneTo(201, ref('Aerobic'))]);
  });

  it('reports a zone without equivalent instead of dropping it', () => {
    const resolved = resolveTargets(
      [
        {
          targets: [
            zoneTo(-2),
            zoneTo(999),
            zoneTo(102, null),
            { targetType: 'PACE', targetValue: 4 },
          ],
        },
      ],
      context({}, [named(500, OTHER, 0, 'Recovery')]),
      OTHER,
      'RUNNING',
    );

    expect(resolved.missing).toEqual([
      { kind: 'zone', zoneType: null, name: null },
      { kind: 'zone', zoneType: 'HEARTRATE', name: 'Threshold' },
    ]);
  });

  it("keeps the lower zone of a range, resolved to the athlete's", () => {
    const resolved = resolveTargets(
      [
        {
          targets: [
            {
              targetType: 'ZONE',
              targetValue: null,
              targetMin: 101,
              targetMax: 102,
            },
          ],
        },
      ],
      context(),
      ATHLETE,
      'RUNNING',
    );

    expect(targetsOf(resolved.steps)).toEqual([zoneTo(201, ref('Aerobic'))]);
  });

  it('reports each metric a percentage target needs and the athlete lacks', () => {
    const percent = (metricType: string) => ({
      targetType: 'POWER',
      targetMin: 0.9,
      targetMax: 1.05,
      metricType,
    });
    const steps = [
      { targets: [percent('FTP_CYCLING'), percent('HR_MAX')] },
      { targets: [percent('FTP_CYCLING')] },
    ];

    expect(
      resolveTargets(steps, context({ [ATHLETE]: ['HR_MAX'] }), ATHLETE, null)
        .missing,
    ).toEqual([{ kind: 'metric', metricType: 'FTP_CYCLING' }]);
    expect(
      resolveTargets(
        steps,
        context({ [ATHLETE]: ['HR_MAX', 'FTP_CYCLING'] }),
        ATHLETE,
        null,
      ),
    ).toEqual({ steps, missing: [] });
  });
});

describe('loading what resolution needs', () => {
  const stored = [
    {
      trainingZoneId: 101,
      athleteId: COACH,
      type: 'HEARTRATE',
      index: 1,
      name: 'Endurance',
      values: [{ sports: [] }],
    },
    {
      trainingZoneId: 201,
      athleteId: ATHLETE,
      type: 'HEARTRATE',
      index: 1,
      name: 'endurance',
      values: [{ sports: [] }],
    },
  ];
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
          stored.filter(
            (z) =>
              (!where.trainingZoneId ||
                where.trainingZoneId.in.includes(z.trainingZoneId)) &&
              (!where.athleteId || where.athleteId.in.includes(z.athleteId)),
          ),
      ),
    },
    athleteMetric: {
      findMany: jest.fn(async () => [
        { athleteId: ATHLETE, type: 'FTP_CYCLING' },
      ]),
    },
  });
  type Client = Parameters<typeof loadTargetContext>[0];
  const workout = [
    {
      targets: [
        { targetType: 'ZONE', targetValue: 101 },
        { targetType: 'POWER', targetValue: 0.9, metricType: 'FTP_CYCLING' },
      ],
    },
  ];

  it('loads the zones and metrics of several athletes in one go', async () => {
    const prisma = client();
    const context = await loadTargetContext(
      prisma as unknown as Client,
      [ATHLETE, 3],
      [workout],
    );

    expect(context.zones.map((z) => z.trainingZoneId).sort()).toEqual([
      101, 201,
    ]);
    expect(context.metrics.get(ATHLETE)).toEqual(new Set(['FTP_CYCLING']));
    expect(prisma.athleteMetric.findMany).toHaveBeenCalledTimes(1);
  });

  it('queries nothing for a workout without zones or percentages', async () => {
    const prisma = client();
    await loadTargetContext(
      prisma as unknown as Client,
      [ATHLETE],
      [[{ targets: [{ targetType: 'OPEN' }] }]],
    );

    expect(prisma.trainingZone.findMany).not.toHaveBeenCalled();
    expect(prisma.athleteMetric.findMany).not.toHaveBeenCalled();
  });

  it('resolves one athlete', async () => {
    const resolved = await resolveTargetsForAthlete(
      client() as unknown as Client,
      ATHLETE,
      'RUNNING',
      workout,
    );

    expect(resolved.missing).toEqual([]);
    expect(resolved.steps[0].targets[0]).toMatchObject({
      targetValue: 201,
      zoneReference: { type: 'HEARTRATE', name: 'endurance' },
    });
  });
});
