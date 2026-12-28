import { describe, expect, it } from 'vitest';

import { createMetricDtoSchema } from '../../types/dtos/core/metric.dto';
import { METRIC_TYPE } from '../../types/misc/core/metric-type.enum';
import { BETTER_DIRECTION, METRIC_PROFILES } from './metric-profile';

const parse = (type: METRIC_TYPE, value: number) =>
  createMetricDtoSchema.safeParse({ type, value, date: '2026-12-10' }).success;

describe('metric values a person can enter', () => {
  it.each([
    [METRIC_TYPE.SKIN_TEMP_DEVIATION, -0.4, true],
    [METRIC_TYPE.SKIN_TEMP_DEVIATION, -12, false],
    [METRIC_TYPE.WEIGHT, -70, false],
    // A watch writes 0 for "not measured": never entered by hand
    [METRIC_TYPE.HR_REST, 0, false],
    [METRIC_TYPE.HR_REST, 48, true],
    [METRIC_TYPE.HOOPER_INDEX, 3, false],
    [METRIC_TYPE.HOOPER_INDEX, 28, true],
    [METRIC_TYPE.SLEEP_DURATION, 25, false],
    [METRIC_TYPE.DAILY_STEPS, 0, true],
    // Power profile: 0 W / 0 kJ is never a real value. An athlete without a
    // recent sub-60 s effort gets no Pmax suggestion, and a 0 placeholder must
    // never be persisted (review 2.6).
    [METRIC_TYPE.PMAX_CYCLING, 0, false],
    [METRIC_TYPE.PMAX_CYCLING, 787, true],
    [METRIC_TYPE.CRITICAL_POWER_CYCLING, 0, false],
    [METRIC_TYPE.CRITICAL_POWER_CYCLING, 251, true],
    [METRIC_TYPE.W_PRIME_CYCLING, 0, false],
    [METRIC_TYPE.W_PRIME_CYCLING, 22, true],
  ])('%s = %s: %s', (type, value, allowed) => {
    expect(parse(type, value)).toBe(allowed);
  });
});

describe('metric profiles', () => {
  it('agree with the direction the app shows', () => {
    for (const [type, profile] of Object.entries(METRIC_PROFILES)) {
      if (profile.direction === 'neutral') continue;
      expect(BETTER_DIRECTION[type as METRIC_TYPE]).toBe(profile.direction);
    }
  });

  it('keep plausible bounds in order, alerts only where they make sense', () => {
    for (const profile of Object.values(METRIC_PROFILES)) {
      expect(profile.plausibleMin).toBeLessThan(profile.plausibleMax);
    }
    expect(METRIC_PROFILES.BODY_FAT.alerts).toBe(false);
    expect(METRIC_PROFILES.MUSCLE_MASS.alerts).toBe(false);
  });
});
