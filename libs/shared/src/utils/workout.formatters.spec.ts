import { describe, expect, it } from 'vitest';

import { TrainingZone } from '../entities';
import { TRAINING_ZONE_TYPE, WORKOUT_TARGET_TYPE } from '../types';
import { formatTarget } from './workout.formatters';

const zones = [
  { trainingZoneId: 11, type: 'HEARTRATE', index: 1, name: 'Endurance' },
] as TrainingZone[];

const foreign = (name: string) => ({
  targetType: WORKOUT_TARGET_TYPE.ZONE,
  targetValue: 999,
  zoneReference: { type: TRAINING_ZONE_TYPE.HEARTRATE, name },
});

describe('formatTarget for zones', () => {
  it('shows the athlete zone a foreign id names', () => {
    expect(
      formatTarget(foreign('endurance'), undefined, undefined, zones, '?'),
    ).toBe('Endurance');
  });

  it('shows the reference name when the athlete has no such zone', () => {
    expect(
      formatTarget(foreign('Tempo'), undefined, undefined, zones, '?'),
    ).toBe('Tempo');
  });

  it('shows the unknown label without a reference', () => {
    const target = { targetType: WORKOUT_TARGET_TYPE.ZONE, targetValue: 999 };
    expect(formatTarget(target, undefined, undefined, zones, '?')).toBe('?');
  });
});
