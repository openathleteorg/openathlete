import { describe, expect, it } from 'vitest';

import { METRIC_TYPE, WORKOUT_TARGET_TYPE } from '../types';
import { getCompatibleMetrics } from './target-metric.map';

describe('getCompatibleMetrics', () => {
  it('offers only speed metrics for a pace', () => {
    expect(getCompatibleMetrics(WORKOUT_TARGET_TYPE.PACE)).toEqual([
      METRIC_TYPE.VMA,
      METRIC_TYPE.PACE_THRESHOLD,
    ]);
  });
});
