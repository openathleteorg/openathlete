import { describe, expect, it } from 'vitest';

import { createCycleDtoSchema } from '../../dtos';
import { CYCLE_KIND, periodAllowsSport } from './cycle-kind.enum';
import { SPORT_TYPE } from './sport-type.enum';

describe('periodAllowsSport', () => {
  it('leaves only the listed sports possible during a period without training', () => {
    const trip = {
      kind: CYCLE_KIND.TRAVEL,
      allowedSports: [SPORT_TYPE.RUNNING],
    };
    expect(periodAllowsSport(trip, SPORT_TYPE.RUNNING)).toBe(true);
    expect(periodAllowsSport(trip, SPORT_TYPE.CYCLING)).toBe(false);
    // Exact: the road does not imply trails
    expect(periodAllowsSport(trip, SPORT_TYPE.TRAIL_RUNNING)).toBe(false);
  });

  it('leaves none when no sport is listed, or the field is missing', () => {
    expect(
      periodAllowsSport(
        { kind: CYCLE_KIND.ILLNESS, allowedSports: [] },
        SPORT_TYPE.RUNNING,
      ),
    ).toBe(false);
    expect(
      periodAllowsSport({ kind: CYCLE_KIND.ILLNESS }, SPORT_TYPE.RUNNING),
    ).toBe(false);
  });

  it('never limits a training block', () => {
    expect(
      periodAllowsSport(
        { kind: CYCLE_KIND.TRAINING, allowedSports: [] },
        SPORT_TYPE.CYCLING,
      ),
    ).toBe(true);
  });
});

describe('allowedSports of a cycle', () => {
  const cycle = {
    name: 'Trip',
    startDate: '2026-10-15',
    endDate: '2026-10-17',
  };

  it('keeps each sport once and refuses unknown ones', () => {
    expect(
      createCycleDtoSchema.parse({
        ...cycle,
        allowedSports: ['RUNNING', 'STRENGTH', 'RUNNING'],
      }).allowedSports,
    ).toEqual(['RUNNING', 'STRENGTH']);
    expect(
      createCycleDtoSchema.safeParse({ ...cycle, allowedSports: ['CHESS'] })
        .success,
    ).toBe(false);
  });
});
