import { describe, expect, it } from 'vitest';

import { TRAINING_ZONE_TYPE, WORKOUT_TARGET_TYPE } from '../types';
import { zoneValueForSport } from './workout-targets';
import {
  lacksPercentageMetric,
  stepsLackPercentageMetric,
  withZoneReferences,
  zoneAppliesTo,
  zoneForTarget,
} from './workout-targets';

const zone = (
  trainingZoneId: number,
  name: string,
  index: number,
  type = TRAINING_ZONE_TYPE.HEARTRATE,
  sports: string[] = [],
) => ({ trainingZoneId, name, index, type, values: [{ sports }] });

const zoneTarget = (
  targetValue: number,
  zoneReference?: { type: TRAINING_ZONE_TYPE; name: string } | null,
) => ({ targetType: WORKOUT_TARGET_TYPE.ZONE, targetValue, zoneReference });

const endurance = {
  type: TRAINING_ZONE_TYPE.HEARTRATE,
  name: 'Endurance',
};

describe('zoneForTarget', () => {
  const zones = [
    zone(10, 'Recovery', 0),
    zone(11, 'Endurance', 1),
    zone(12, 'Endurance', 2),
    zone(20, 'Endurance', 1, TRAINING_ZONE_TYPE.POWER),
  ];

  it('finds the zone with the target id first', () => {
    expect(zoneForTarget(zoneTarget(10, endurance), zones)).toBe(zones[0]);
  });

  it('finds a foreign id by type and name, lowest index', () => {
    expect(zoneForTarget(zoneTarget(999, endurance), zones)).toBe(zones[1]);
  });

  it('ignores case and whitespace in names', () => {
    const reference = { ...endurance, name: ' end URANCE ' };
    expect(zoneForTarget(zoneTarget(999, reference), zones)).toBe(zones[1]);
  });

  it('only matches zones of the reference type', () => {
    const reference = { type: TRAINING_ZONE_TYPE.PACE, name: 'Endurance' };
    expect(zoneForTarget(zoneTarget(999, reference), zones)).toBeUndefined();
  });

  it('only matches zones for the sport', () => {
    const bySport = [
      zone(30, 'Endurance', 0, TRAINING_ZONE_TYPE.HEARTRATE, ['CYCLING']),
      zone(31, 'Endurance', 1, TRAINING_ZONE_TYPE.HEARTRATE, ['RUNNING']),
    ];
    expect(zoneForTarget(zoneTarget(999, endurance), bySport, 'RUNNING')).toBe(
      bySport[1],
    );
  });

  it('skips the zone with the target id when it is for another sport', () => {
    const bySport = [
      zone(30, 'Endurance', 0, TRAINING_ZONE_TYPE.HEARTRATE, ['CYCLING']),
      zone(31, 'Endurance', 1, TRAINING_ZONE_TYPE.HEARTRATE, ['RUNNING']),
    ];
    expect(zoneForTarget(zoneTarget(30, endurance), bySport, 'RUNNING')).toBe(
      bySport[1],
    );
    expect(
      zoneForTarget(zoneTarget(30, null), bySport, 'RUNNING'),
    ).toBeUndefined();
  });

  it('counts zones without values for every sport', () => {
    const plain = [
      { trainingZoneId: 40, name: 'Endurance', index: 0, type: 'HEARTRATE' },
    ];
    expect(zoneForTarget(zoneTarget(999, endurance), plain, 'RUNNING')).toBe(
      plain[0],
    );
  });

  it('counts a NULL or empty sports list for every sport', () => {
    const anySport = [
      { ...zone(41, 'Endurance', 0), values: [{ sports: null }] },
      zone(42, 'Endurance', 1),
    ];
    expect(zoneForTarget(zoneTarget(999, endurance), anySport, 'RUNNING')).toBe(
      anySport[0],
    );
    expect(zoneAppliesTo(anySport[1], 'CYCLING')).toBe(true);
  });

  it('finds nothing for a foreign id without a reference', () => {
    expect(zoneForTarget(zoneTarget(999, null), zones)).toBeUndefined();
  });

  it('finds nothing for a target that is not a zone', () => {
    const target = {
      targetType: WORKOUT_TARGET_TYPE.HEARTRATE,
      targetValue: 10,
    };
    expect(zoneForTarget(target, zones)).toBeUndefined();
  });
});

describe('withZoneReferences', () => {
  const zones = [zone(10, ' Tempo ', 2)];

  it('names the athlete zone a target points to, in repeats too', () => {
    const steps = [
      {
        targets: [zoneTarget(10, endurance)],
        repeatBlock: { childSteps: [{ targets: [zoneTarget(10)] }] },
      },
    ];
    const tempo = { type: TRAINING_ZONE_TYPE.HEARTRATE, name: 'Tempo' };
    const [step] = withZoneReferences(steps, zones);
    expect(step.targets[0].zoneReference).toEqual(tempo);
    expect(step.repeatBlock.childSteps[0].targets[0].zoneReference).toEqual(
      tempo,
    );
  });

  it('keeps the reference of an id that is not the athlete zone', () => {
    const steps = [{ targets: [zoneTarget(999, endurance)] }];
    expect(withZoneReferences(steps, zones)).toEqual(steps);
  });

  it('returns the same steps when nothing changes', () => {
    const steps = [
      {
        targets: [
          zoneTarget(10, { type: TRAINING_ZONE_TYPE.HEARTRATE, name: 'Tempo' }),
        ],
      },
    ];
    expect(withZoneReferences(steps, zones)[0]).toBe(steps[0]);
  });
});

describe('lacksPercentageMetric', () => {
  const target = (
    targetType: WORKOUT_TARGET_TYPE,
    values: { targetValue?: number; targetMin?: number; targetMax?: number },
    metricType: string | null = null,
  ) => ({ targetType, metricType, ...values });

  it('flags a fraction without the metric it is a share of', () => {
    expect(
      lacksPercentageMetric(
        target(WORKOUT_TARGET_TYPE.HEARTRATE, { targetValue: 0.8 }),
      ),
    ).toBe(true);
    expect(
      lacksPercentageMetric(
        target(WORKOUT_TARGET_TYPE.POWER, { targetMin: 0.9, targetMax: 1.05 }),
      ),
    ).toBe(true);
  });

  it('accepts percentages that name their metric', () => {
    expect(
      lacksPercentageMetric(
        target(WORKOUT_TARGET_TYPE.HEARTRATE, { targetValue: 0.8 }, 'HR_MAX'),
      ),
    ).toBe(false);
  });

  it('accepts a slow absolute pace, stored in m/s', () => {
    expect(
      lacksPercentageMetric(
        target(WORKOUT_TARGET_TYPE.PACE, { targetMin: 1.2, targetMax: 2 }),
      ),
    ).toBe(false);
  });

  it('accepts absolute values', () => {
    expect(
      lacksPercentageMetric(
        target(WORKOUT_TARGET_TYPE.HEARTRATE, { targetValue: 150 }),
      ),
    ).toBe(false);
    expect(
      lacksPercentageMetric(
        target(WORKOUT_TARGET_TYPE.POWER, { targetValue: 0 }),
      ),
    ).toBe(false);
  });

  it('ignores target types without a reference metric', () => {
    expect(
      lacksPercentageMetric(
        target(WORKOUT_TARGET_TYPE.ZONE, { targetValue: 1 }),
      ),
    ).toBe(false);
    expect(
      lacksPercentageMetric(
        target(WORKOUT_TARGET_TYPE.CADENCE, { targetValue: 1 }),
      ),
    ).toBe(false);
  });

  it('looks into repeats', () => {
    const steps = [
      {
        targets: [],
        repeatBlock: {
          childSteps: [
            {
              targets: [
                target(WORKOUT_TARGET_TYPE.POWER, { targetValue: 0.95 }),
              ],
            },
          ],
        },
      },
    ];
    expect(stepsLackPercentageMetric(steps)).toBe(true);
    expect(stepsLackPercentageMetric([{ targets: [] }])).toBe(false);
  });
});

describe('zone values for a sport', () => {
  it('selects sport-specific values before generic values and refuses unrelated sports', () => {
    const generic = { sports: [], min: 0, max: 100 };
    const virtual = { sports: ['VIRTUAL_RIDE'], min: 50, max: 80 };
    expect(zoneValueForSport([generic, virtual], 'VIRTUAL_RIDE')).toEqual(
      virtual,
    );
    expect(zoneValueForSport([generic], 'VIRTUAL_RIDE')).toEqual(generic);
    expect(zoneValueForSport([virtual], 'RUNNING')).toBeUndefined();
    expect(
      zoneValueForSport([{ sports: null, min: 0, max: 10 }], 'CYCLING')?.max,
    ).toBe(10);
  });
});
