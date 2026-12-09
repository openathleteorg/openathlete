// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import type { Event } from '@openathlete/shared';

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
  it('lets the user keep warm-up and cooldown at range midpoints', () => {
    const result = workoutZwo(
      event([step({ stepType: 'COOLDOWN', targets: [power(0.3, 0.4)] })]),
      { ramps: false },
    );
    expect(result.xml).toContain('SteadyState');
    expect(result.xml).toContain('Power="0.35"');
    expect(result.xml).toContain('30–40% FTP');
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
  it('uses the local session day and a safe filename', () => {
    expect(workoutZwoFileName(event())).toBe('2026-12-06-A-B-ride.zwo');
  });
});
