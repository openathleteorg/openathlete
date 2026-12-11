import { describe, expect, it } from 'vitest';

import type { UnitSystem } from '@openathlete/shared';
import {
  SPORT_TYPE,
  TRAINING_ZONE_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import type { ZoneInfo, ZonesByType } from '../workout/workout-profile';
import { parseLines, parseTargets } from './line-parse';
import { paceExamples, quickExamples } from './quick-add-text';
import type { BuilderEnv } from './use-builder-env';

const paceZones = Array.from({ length: 5 }, (_, index) => ({
  id: 300 + index,
  index,
  name: `Z${index + 1}`,
  color: 'var(--zone)',
  min: 0,
  max: 0,
})) as ZoneInfo[];

function env(
  sport: SPORT_TYPE,
  unitSystem: UnitSystem = 'METRIC',
  withPaceZones = false,
): BuilderEnv {
  const zonesByType: ZonesByType = {
    [TRAINING_ZONE_TYPE.HEARTRATE]: [],
    [TRAINING_ZONE_TYPE.POWER]: [],
    [TRAINING_ZONE_TYPE.PACE]: withPaceZones ? paceZones : [],
  };
  return {
    sport,
    athleteId: 7,
    zones: withPaceZones
      ? paceZones.map((zone) => ({
          trainingZoneId: zone.id,
          type: TRAINING_ZONE_TYPE.PACE,
          index: zone.index,
          name: zone.name,
        }))
      : [],
    zonesByType,
    zoneType: TRAINING_ZONE_TYPE.PACE,
    zoneTypes: [],
    setZoneType: () => {},
    metrics: undefined,
    locale: 'en',
    unitSystem,
  };
}

describe('quickExamples', () => {
  it('shows runners a pace interval in their units', () => {
    expect(quickExamples(env(SPORT_TYPE.RUNNING))[1]).toBe(
      "6x(1km 3:50/km / 2' Z1)",
    );
    expect(quickExamples(env(SPORT_TYPE.RUNNING, 'IMPERIAL'))[1]).toBe(
      "6x(1mi 6:10/mi / 2' Z1)",
    );
  });

  it('keeps zones for sports coached in speed or power', () => {
    expect(quickExamples(env(SPORT_TYPE.ROWING))[1]).toBe("6x(1km Z4 / 2' Z1)");
    expect(quickExamples(env(SPORT_TYPE.CYCLING))[1]).toBe(
      "3x(10' 95% / 5' Z1)",
    );
  });

  it('reads the pace examples back as a pace', () => {
    for (const [sport, units] of [
      [SPORT_TYPE.RUNNING, 'METRIC'],
      [SPORT_TYPE.RUNNING, 'IMPERIAL'],
      [SPORT_TYPE.SWIMMING, 'METRIC'],
      [SPORT_TYPE.SWIMMING, 'IMPERIAL'],
    ] as const) {
      const builder = env(sport, units, true);
      const { steps, issues } = parseLines(quickExamples(builder)[1], builder);
      expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
      const effort = steps[0].repeatBlock?.childSteps[0];
      expect(effort?.targets?.[0]?.targetType).toBe(WORKOUT_TARGET_TYPE.PACE);
    }
  });
});

describe('paceExamples', () => {
  it('writes paces in the units the user chose', () => {
    expect(paceExamples(env(SPORT_TYPE.RUNNING))).toEqual([
      '4:30/km',
      '4:20-4:30/km',
      '95% VMA',
    ]);
    expect(paceExamples(env(SPORT_TYPE.RUNNING, 'IMPERIAL'))).toEqual([
      '7:15/mi',
      '7:00-7:15/mi',
      '95% VMA',
    ]);
    expect(paceExamples(env(SPORT_TYPE.SWIMMING, 'IMPERIAL'))[0]).toBe(
      '1:35/100y',
    );
  });

  it('suggests a pace zone to an athlete who has them', () => {
    expect(paceExamples(env(SPORT_TYPE.RUNNING, 'METRIC', true))).toContain(
      'Z4 Pace',
    );
  });

  it('suggests no pace where the sport is coached in speed', () => {
    expect(paceExamples(env(SPORT_TYPE.CYCLING))).toEqual([]);
  });

  it('gives examples the pace field understands', () => {
    for (const units of ['METRIC', 'IMPERIAL'] as const) {
      for (const sport of [
        SPORT_TYPE.RUNNING,
        SPORT_TYPE.WALK,
        SPORT_TYPE.SWIMMING,
        SPORT_TYPE.ROWING,
      ]) {
        const builder = env(sport, units, true);
        for (const example of paceExamples(builder)) {
          const targets = parseTargets(example, builder);
          expect(targets, `${sport} ${example}`).toHaveLength(1);
          expect([
            WORKOUT_TARGET_TYPE.PACE,
            WORKOUT_TARGET_TYPE.ZONE,
          ]).toContain(targets?.[0].targetType);
        }
      }
    }
  });
});
