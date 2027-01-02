// @vitest-environment jsdom
import {
  buildZonesByType,
  flattenSteps,
} from '@/components/workout/workout-profile';
import { describe, expect, it } from 'vitest';

import {
  type Event,
  SPORT_TYPE,
  type WorkoutStepDto,
} from '@openathlete/shared';

import { workoutZwo, workoutZwoFileName } from './workout-zwo';

const power = (min = 0.45, max = min) => ({
  targetType: 'POWER',
  metricType: 'FTP_CYCLING',
  targetMin: min,
  targetMax: max,
});
const step = (overrides = {}) => ({
  workoutStepId: 1,
  orderIndex: 0,
  stepType: 'STEADY',
  durationType: 'TIME',
  durationValue: 300,
  name: 'Ride',
  notes: null,
  targets: [power()],
  ...overrides,
});
const event = (steps: unknown[] = [step()], overrides = {}) =>
  ({
    type: 'TRAINING',
    eventId: 1,
    athleteId: 1,
    sport: 'VIRTUAL_RIDE',
    name: 'A & B <ride>',
    description: 'Suave "&" fácil',
    startDate: new Date(2026, 11, 6, 12),
    workout: { steps },
    ...overrides,
  }) as unknown as Event;
const parse = (xml: string) =>
  new DOMParser().parseFromString(xml, 'application/xml');

describe('planned workout ZWO', () => {
  it('exports session objectives without changing the power steps or cues', () => {
    const steps = [
      step({ notes: 'Stay seated', targets: [power(0.75)] }),
      step({ orderIndex: 1, workoutStepId: 2, targets: [power(0.9)] }),
    ];
    const original = workoutZwo(event(steps));
    const cleared = workoutZwo(event(steps, { objectives: [] }));
    expect(cleared).toEqual(original);
    expect(original.xml).toContain('<tags/>');
    const tagged = workoutZwo(
      event(steps, { objectives: ['ENDURANCE', 'CLIMBING'] }),
    );
    const doc = parse(tagged.xml);
    expect(
      [...doc.querySelectorAll('workout_file > tags > tag')].map((tag) =>
        tag.getAttribute('name'),
      ),
    ).toEqual(['Endurance', 'Climbing']);
    expect(tagged.xml.replace(/<tags>.*<\/tags>/, '<tags/>')).toBe(
      original.xml,
    );
  });

  it('allows at least 15 seconds and extends long messages automatically', () => {
    const duration = (notes: string | null) =>
      Number(
        parse(workoutZwo(event([step({ notes })])).xml)
          .querySelector('textevent')
          ?.getAttribute('duration'),
      );
    expect(duration(null)).toBe(15);
    expect(duration('Long instruction '.repeat(30))).toBeGreaterThan(15);
  });
  it('clips long messages at the next cue and the block boundary', () => {
    const doc = parse(
      workoutZwo(
        event([
          step({ durationValue: 30, notes: 'Long instruction '.repeat(30) }),
        ]),
        {
          cues: {
            1: [
              { offsetSeconds: 20, message: 'Final instruction '.repeat(30) },
            ],
          },
        },
      ).xml,
    );
    expect(
      [...doc.querySelectorAll('textevent')].map((c) =>
        c.getAttribute('duration'),
      ),
    ).toEqual(['20', '10']);
  });
  it('combines coincident cues before estimating their reading time', () => {
    const doc = parse(
      workoutZwo(event(), {
        cues: {
          1: [{ offsetSeconds: 0, message: 'Extra instruction '.repeat(30) }],
        },
      }).xml,
    );
    expect(doc.querySelectorAll('textevent')).toHaveLength(1);
    expect(doc.querySelector('textevent')?.getAttribute('message')).toContain(
      'Extra instruction',
    );
    expect(
      Number(doc.querySelector('textevent')?.getAttribute('duration')),
    ).toBeGreaterThan(15);
  });
  it('limits even the minimum display time to a short interval', () => {
    const doc = parse(workoutZwo(event([step({ durationValue: 8 })])).xml);
    expect(doc.querySelector('textevent')?.getAttribute('duration')).toBe('8');
  });
  it('exports well-formed XML, FTP fractions, cadence and escaped notes', () => {
    const output = workoutZwo(
      event([
        step({
          notes: 'Relaja & respira <suave>',
          targets: [power(0.5), { targetType: 'CADENCE', targetValue: 90 }],
        }),
      ]),
    );
    const doc = parse(output.xml);
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelector('name')?.textContent).toBe('A & B <ride>');
    expect(doc.querySelector('SteadyState')?.getAttribute('Power')).toBe('0.5');
    expect(doc.querySelector('SteadyState')?.getAttribute('Cadence')).toBe(
      '90',
    );
    expect(doc.querySelector('textevent')?.getAttribute('message')).toContain(
      'Relaja & respira <suave>',
    );
  });
  it('exports a 35-minute recovery session with increasing/decreasing ramps and RPE as text', () => {
    const output = workoutZwo(
      event([
        step({
          stepType: 'WARMUP',
          durationValue: 600,
          targets: [power(0.35, 0.45)],
        }),
        step({
          orderIndex: 1,
          durationValue: 1200,
          targets: [
            power(0.45, 0.55),
            { targetType: 'RPE', targetMin: 2, targetMax: 3 },
          ],
        }),
        step({
          orderIndex: 2,
          stepType: 'COOLDOWN',
          durationValue: 300,
          targets: [power(0.3, 0.4)],
        }),
      ]),
    );
    const doc = parse(output.xml);
    expect(output.durationSeconds).toBe(2100);
    expect(doc.querySelector('Warmup')?.getAttribute('PowerLow')).toBe('0.35');
    expect(doc.querySelector('Warmup')?.getAttribute('PowerHigh')).toBe('0.45');
    expect(doc.querySelector('SteadyState')?.getAttribute('Power')).toBe('0.5');
    expect(doc.querySelector('Cooldown')?.getAttribute('PowerLow')).toBe('0.4');
    expect(doc.querySelector('Cooldown')?.getAttribute('PowerHigh')).toBe(
      '0.3',
    );
    expect(output.xml).toContain('RPE 2–3/10');
    expect(output.hasRanges).toBe(true);
  });
  it('does not invent cadence or power for an RPE-only segment', () => {
    const result = workoutZwo(
      event([step({ targets: [{ targetType: 'RPE', targetValue: 2 }] })]),
    );
    const doc = parse(result.xml);
    expect(result.hasFreeRide).toBe(true);
    expect(doc.querySelector('FreeRide')?.hasAttribute('Power')).toBe(false);
    expect(doc.querySelector('FreeRide')?.hasAttribute('Cadence')).toBe(false);
  });
  it.each(['watts', 'fraction'] as const)(
    'rounds %s targets to four fraction decimals and two percentage decimals',
    (unit) => {
      const target = (min: number, max: number) =>
        unit === 'watts'
          ? { targetType: 'POWER', targetMin: min, targetMax: max }
          : power(min / 183, max / 183);
      const e = event([
        step({ stepType: 'WARMUP', targets: [target(82, 95)] }),
        step({ orderIndex: 1, targets: [target(95, 119)] }),
        step({
          orderIndex: 2,
          stepType: 'COOLDOWN',
          targets: [target(82, 95)],
        }),
      ]);
      const before = JSON.stringify(e);
      const doc = parse(workoutZwo(e, { ftp: 183 }).xml);
      expect(doc.querySelector('parsererror')).toBeNull();
      expect(doc.querySelector('Warmup')?.getAttribute('PowerLow')).toBe(
        '0.4481',
      );
      expect(doc.querySelector('Warmup')?.getAttribute('PowerHigh')).toBe(
        '0.5191',
      );
      expect(doc.querySelector('SteadyState')?.getAttribute('Power')).toBe(
        '0.5847',
      );
      expect(doc.querySelector('Cooldown')?.getAttribute('PowerLow')).toBe(
        '0.5191',
      );
      expect(doc.querySelector('Cooldown')?.getAttribute('PowerHigh')).toBe(
        '0.4481',
      );
      expect(
        [...doc.querySelectorAll('textevent')].map((cue) =>
          cue.getAttribute('message'),
        ),
      ).toEqual([
        'Ride — 44.81 → 51.91% FTP',
        'Ride — 51.91–65.03% FTP',
        'Ride — 51.91 → 44.81% FTP',
      ]);
      expect(JSON.stringify(e)).toBe(before);
    },
  );
  it('requires measured FTP for watt targets and converts them to fractions', () => {
    const e = event([
      step({ targets: [{ targetType: 'POWER', targetValue: 100 }] }),
    ]);
    expect(() => workoutZwo(e)).toThrow('ftp');
    expect(workoutZwo(e, { ftp: 200 }).xml).toContain('Power="0.5"');
    expect(() => workoutZwo(e, { ftp: Infinity })).toThrow('ftp');
  });
  it('rejects unsupported HR/zone targets and distance-based blocks', () => {
    expect(() =>
      workoutZwo(
        event([step({ targets: [{ targetType: 'ZONE', targetValue: 1 }] })]),
      ),
    ).toThrow('unsupported');
    expect(() =>
      workoutZwo(
        event([
          step({ targets: [{ targetType: 'HEARTRATE', targetValue: 120 }] }),
        ]),
      ),
    ).toThrow('unsupported');
    expect(() =>
      workoutZwo(event([step({ durationType: 'DISTANCE' })])),
    ).toThrow('unsupported');
  });
  it('retains order and cue timing when expanding repeats', () => {
    const result = workoutZwo(
      event([
        step({
          stepType: 'REPEAT',
          repeatBlock: {
            repetitions: 2,
            childSteps: [
              step({ orderIndex: 1, durationValue: 30 }),
              step({ orderIndex: 0, durationValue: 60 }),
            ],
          },
        }),
      ]),
      { cues: { 1: [{ offsetSeconds: 15, message: 'Relaja los hombros' }] } },
    );
    const doc = parse(result.xml);
    expect(
      [...doc.querySelectorAll('SteadyState')].map((s) =>
        s.getAttribute('Duration'),
      ),
    ).toEqual(['60', '30', '60', '30']);
    expect([
      ...doc.querySelectorAll('textevent[timeoffset="15"]'),
    ]).toHaveLength(4);
  });
  it('rejects invalid cue offsets and empty messages', () => {
    for (const offsetSeconds of [-1, 300, NaN])
      expect(() =>
        workoutZwo(event(), {
          cues: { 1: [{ offsetSeconds, message: 'Cue' }] },
        }),
      ).toThrow('cue');
    expect(() =>
      workoutZwo(event(), {
        cues: { 1: [{ offsetSeconds: 1, message: ' ' }] },
      }),
    ).toThrow('cue');
  });
  it('rejects invalid durations, unordered ranges and multiple power targets', () => {
    for (const durationValue of [0, -1, Infinity])
      expect(() => workoutZwo(event([step({ durationValue })]))).toThrow(
        'unsupported',
      );
    expect(() =>
      workoutZwo(event([step({ targets: [power(0.8, 0.5)] })])),
    ).toThrow('unsupported');
    expect(() =>
      workoutZwo(event([step({ targets: [power(), power()] })])),
    ).toThrow('unsupported');
  });
  it('accepts 250 emitted blocks including repeats and rejects the next block', () => {
    const repeated = step({
      stepType: 'REPEAT',
      repeatBlock: {
        repetitions: 2,
        childSteps: Array.from({ length: 125 }, (_, orderIndex) =>
          step({ orderIndex, durationValue: 1 }),
        ),
      },
    });
    const doc = parse(workoutZwo(event([repeated])).xml);
    expect(doc.querySelector('workout')?.children).toHaveLength(250);
    expect(() =>
      workoutZwo(event([repeated, step({ durationValue: 1 })])),
    ).toThrow('limit');
  });
  it('bounds expanded repetitions and total duration', () => {
    expect(() => workoutZwo(event([step({ durationValue: 21601 })]))).toThrow(
      'limit',
    );
    expect(() =>
      workoutZwo(
        event([
          step({
            stepType: 'REPEAT',
            repeatBlock: {
              repetitions: 99,
              childSteps: Array.from({ length: 7 }, (_, orderIndex) =>
                step({ orderIndex, durationValue: 1 }),
              ),
            },
          }),
        ]),
      ),
    ).toThrow('limit');
  });
  it('never treats an activity or non-cycling session as a cycling workout', () => {
    expect(() => workoutZwo(event([]))).toThrow('unsupported');
    expect(() => workoutZwo(event(undefined, { sport: 'YOGA' }))).toThrow(
      'unsupported',
    );
    expect(() => workoutZwo(event(undefined, { type: 'ACTIVITY' }))).toThrow(
      'unsupported',
    );
  });
  it('uses the athlete’s session day and a safe filename', () => {
    const session = event(undefined, {
      startDate: new Date('2026-12-06T02:00:00Z'),
    });
    expect(workoutZwoFileName(session, 'America/Bogota')).toBe(
      '2026-12-05-A-B-ride.zwo',
    );
    expect(workoutZwoFileName(session)).toBe('2026-12-06-A-B-ride.zwo');
    expect(workoutZwoFileName(session, 'Invalid/Zone')).toBe(
      '2026-12-06-A-B-ride.zwo',
    );
  });
});

describe('ZWO configured zones and compact intervals', () => {
  const zones = [
    {
      trainingZoneId: 36,
      type: 'POWER',
      index: 0,
      name: 'Zona 1',
      values: [{ min: 0, max: 102, sports: ['VIRTUAL_RIDE'] }],
    },
  ];
  const target = {
    targetType: 'ZONE',
    targetValue: 36,
    zoneReference: { type: 'POWER', name: 'Zona 1' },
  };
  it('exports the actual profile endpoints for ranges, watts and zones', () => {
    const steps = [
      step({ stepType: 'WARMUP', targets: [power(0.28, 0.56)] }),
      step({
        orderIndex: 1,
        stepType: 'COOLDOWN',
        targets: [power(0.28, 0.56)],
      }),
      step({ orderIndex: 2, stepType: 'WARMUP', targets: [target] }),
      step({
        orderIndex: 3,
        stepType: 'COOLDOWN',
        targets: [{ targetType: 'POWER', targetMin: 50, targetMax: 100 }],
      }),
      step({ orderIndex: 4, stepType: 'STEADY', targets: [power(0.6, 0.8)] }),
      step({ orderIndex: 5, stepType: 'WARMUP', targets: [power(0.5)] }),
    ];
    const ftp = 200;
    const chart = flattenSteps(
      steps as unknown as WorkoutStepDto[],
      buildZonesByType(
        zones as unknown as Parameters<typeof buildZonesByType>[0],
        SPORT_TYPE.VIRTUAL_RIDE,
      ),
      { FTP_CYCLING: { value: ftp } },
      SPORT_TYPE.VIRTUAL_RIDE,
    );
    const xml = parse(workoutZwo(event(steps), { ftp, zones }).xml);
    const blocks = [...xml.querySelectorAll('workout > *')];
    expect(blocks).toHaveLength(chart.length);
    expect(chart.map((segment) => segment.powerProfile)).toEqual([
      { start: 0.28, end: 0.56 },
      { start: 0.56, end: 0.28 },
      { start: 0.255, end: 0.255 },
      { start: 0.5, end: 0.25 },
      { start: 0.7, end: 0.7 },
      { start: 0.5, end: 0.5 },
    ]);
    for (const [index, block] of blocks.entries()) {
      const profile = chart[index].powerProfile!;
      expect(
        Number(block.getAttribute('PowerLow') ?? block.getAttribute('Power')),
      ).toBeCloseTo(profile.start, 4);
      expect(
        Number(block.getAttribute('PowerHigh') ?? block.getAttribute('Power')),
      ).toBeCloseTo(profile.end, 4);
      expect(block.tagName === 'Warmup' || block.tagName === 'Cooldown').toBe(
        chart[index].isWarmup || chart[index].isCooldown,
      );
    }
  });

  it.each(['WARMUP', 'COOLDOWN'] as const)(
    'exports a %s zone at its midpoint',
    (stepType) => {
      const workout = event([step({ stepType, targets: [target] })]);
      const original = structuredClone(workout);
      const result = workoutZwo(workout, { zones, ftp: 185 });
      const doc = parse(result.xml);
      expect(doc.querySelector('Warmup, Cooldown')).toBeNull();
      const block = doc.querySelector('SteadyState');
      expect(block?.getAttribute('Power')).toBe('0.2757');
      expect(
        block?.querySelector('textevent')?.getAttribute('message'),
      ).toContain('0–55.14% FTP');
      expect(workout).toEqual(original);
    },
  );
  it('uses a copied zone reference and prefers sport-specific bounds over generic bounds', () => {
    const workout = event([
      step({ targets: [{ ...target, targetValue: 999 }] }),
    ]);
    const result = workoutZwo(workout, {
      ftp: 200,
      zones: [
        {
          ...zones[0],
          values: [
            { min: 100, max: 200, sports: [] },
            { min: 80, max: 120, sports: ['VIRTUAL_RIDE'] },
          ],
        },
      ],
    });
    expect(
      parse(result.xml).querySelector('SteadyState')?.getAttribute('Power'),
    ).toBe('0.5');
  });
  it('does not guess watts from another sport, missing zones or heart-rate zones', () => {
    const workout = event([step({ targets: [target] })]);
    expect(() => workoutZwo(workout, { ftp: 200 })).toThrow('unsupported');
    expect(() =>
      workoutZwo(workout, {
        ftp: 200,
        zones: [
          { ...zones[0], values: [{ min: 80, max: 120, sports: ['RUNNING'] }] },
        ],
      }),
    ).toThrow('unsupported');
    expect(() =>
      workoutZwo(workout, {
        ftp: 200,
        zones: [{ ...zones[0], type: 'HEARTRATE' }],
      }),
    ).toThrow('unsupported');
    expect(() => workoutZwo(workout, { zones })).toThrow('ftp');
  });
  const repeated = (repetitions = 3) =>
    step({
      stepType: 'REPEAT',
      repeatBlock: {
        repetitions,
        childSteps: [
          step({
            workoutStepId: 11,
            stepType: 'INTERVAL_ACTIVE',
            durationValue: 60,
            targets: [power(0.9), { targetType: 'CADENCE', targetValue: 90 }],
          }),
          step({
            workoutStepId: 12,
            orderIndex: 1,
            stepType: 'INTERVAL_REST',
            durationValue: 30,
            targets: [power(0.5), { targetType: 'CADENCE', targetValue: 80 }],
          }),
        ],
      },
    });
  it('encodes active/recovery repeats with cadence and every cue bounded to its original interval', () => {
    const result = workoutZwo(event([repeated()]), {
      cues: { 11: [{ offsetSeconds: 45, message: 'Final 15 seconds' }] },
    });
    const doc = parse(result.xml),
      block = doc.querySelector('IntervalsT')!;
    expect(block.getAttribute('Repeat')).toBe('3');
    expect(block.getAttribute('OnPower')).toBe('0.9');
    expect(block.getAttribute('OffPower')).toBe('0.5');
    expect(block.getAttribute('OnDuration')).toBe('60');
    expect(block.getAttribute('OffDuration')).toBe('30');
    expect(block.getAttribute('Cadence')).toBe('90');
    expect(block.getAttribute('CadenceResting')).toBe('80');
    expect(result.durationSeconds).toBe(270);
    const cues = [...block.querySelectorAll('textevent')];
    expect(cues.map((cue) => Number(cue.getAttribute('timeoffset')))).toEqual([
      0, 45, 60, 90, 135, 150, 180, 225, 240,
    ]);
    for (const cue of cues) {
      const offset = Number(cue.getAttribute('timeoffset'));
      const cycleOffset = offset % 90;
      expect(Number(cue.getAttribute('duration'))).toBeLessThanOrEqual(
        (cycleOffset < 60 ? 60 : 90) - cycleOffset,
      );
    }
  });
  it('counts compact XML blocks rather than expanded effort/recovery pairs, while keeping the duration limit', () => {
    const workout = event(
      Array.from({ length: 2 }, (_, orderIndex) => ({
        ...repeated(99),
        orderIndex,
      })),
    );
    const result = workoutZwo(workout);
    expect(parse(result.xml).querySelectorAll('IntervalsT')).toHaveLength(2);
    expect(result.durationSeconds).toBe(17820);
    expect(() =>
      workoutZwo(event([repeated(99), repeated(99), repeated(99)])),
    ).toThrow('limit');
  });

  it('compacts three distinct effort/recovery pairs inside each series and keeps the long rest', () => {
    const leaves = Array.from({ length: 6 }, (_, index) =>
      step({
        workoutStepId: index + 101,
        orderIndex: index,
        stepType: index % 2 ? 'INTERVAL_REST' : 'INTERVAL_ACTIVE',
        durationValue: 60,
        notes: `Instruction ${index + 1}`,
        targets: [power(index % 2 ? 0.5 : 1.2)],
      }),
    );
    const workout = event([
      step({ stepType: 'WARMUP', durationValue: 1500 }),
      step({
        orderIndex: 1,
        stepType: 'REPEAT',
        repeatBlock: {
          repetitions: 2,
          childSteps: [
            ...leaves,
            step({
              orderIndex: 6,
              stepType: 'INTERVAL_REST',
              durationValue: 300,
              notes: 'Long rest',
              targets: [power(0.5)],
            }),
          ],
        },
      }),
      step({ orderIndex: 2, stepType: 'COOLDOWN', durationValue: 780 }),
    ]);
    const original = structuredClone(workout);
    const result = workoutZwo(workout);
    const doc = parse(result.xml);
    expect(result.durationSeconds).toBe(3600);
    expect(
      [...doc.querySelectorAll('IntervalsT')].map((node) =>
        node.getAttribute('Repeat'),
      ),
    ).toEqual(['3', '3']);
    expect(
      [...doc.querySelectorAll('SteadyState')].map((node) =>
        node.getAttribute('Duration'),
      ),
    ).toEqual(['1500', '300', '300', '780']);
    for (const node of doc.querySelectorAll('IntervalsT')) {
      const messages = [...node.querySelectorAll('textevent')];
      expect(messages.map((cue) => cue.getAttribute('timeoffset'))).toEqual([
        '0',
        '60',
        '120',
        '180',
        '240',
        '300',
      ]);
      expect(
        messages.map((cue, index) =>
          cue.getAttribute('message')?.includes(`Instruction ${index + 1}`),
        ),
      ).toEqual(Array(6).fill(true));
    }
    expect(workout).toEqual(original);
  });

  it.each(['power', 'cadence', 'duration'] as const)(
    'keeps different %s prescriptions as independent intervals',
    (different) => {
      const leaves = Array.from({ length: 6 }, (_, index) =>
        step({
          orderIndex: index,
          stepType: index % 2 ? 'INTERVAL_REST' : 'INTERVAL_ACTIVE',
          durationValue: different === 'duration' ? 60 + index : 60,
          targets: [
            power(different === 'power' ? 0.5 + index / 10 : 0.5),
            {
              targetType: 'CADENCE',
              targetValue: different === 'cadence' ? 80 + index : 80,
            },
          ],
        }),
      );
      const doc = parse(workoutZwo(event(leaves)).xml);
      expect(doc.querySelector('IntervalsT')).toBeNull();
      expect(doc.querySelectorAll('SteadyState')).toHaveLength(6);
    },
  );
});
