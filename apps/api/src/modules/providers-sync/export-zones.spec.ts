import type { NormalizedWorkout } from '@openathlete/shared';

import { resolveExportZones } from './export-zones';

const zones = [
  { trainingZoneId: 10, type: 'HEARTRATE', index: 0, name: 'Endurance' },
  { trainingZoneId: 11, type: 'HEARTRATE', index: 1, name: 'Threshold' },
];

const step = (target: Record<string, unknown>) => ({
  orderIndex: 0,
  stepType: 'ACTIVE',
  durationType: 'TIME',
  durationValue: 600,
  targets: [target],
});

const workout = (...targets: Record<string, unknown>[]) =>
  ({
    sport: 'RUNNING',
    title: 'Tempo',
    steps: targets.map(step),
  }) as unknown as NormalizedWorkout;

describe('resolveExportZones', () => {
  it('keeps a target whose zone still exists', () => {
    const { workout: out, lostSteps } = resolveExportZones(
      workout({
        targetType: 'ZONE',
        targetValue: 11,
        zoneReference: { type: 'HEARTRATE', name: 'Threshold' },
      }),
      zones,
    );
    expect(out.steps[0].targets[0]).toEqual({
      targetType: 'ZONE',
      targetValue: 11,
    });
    expect(lostSteps).toBe(0);
  });

  it('points a deleted zone to the zone of the same type and name', () => {
    const { workout: out, lostSteps } = resolveExportZones(
      workout({
        targetType: 'ZONE',
        targetValue: 99,
        zoneReference: { type: 'HEARTRATE', name: 'threshold' },
      }),
      zones,
    );
    expect(out.steps[0].targets[0].targetValue).toBe(11);
    expect(lostSteps).toBe(0);
  });

  it('counts the steps whose zone has no equivalent', () => {
    const { workout: out, lostSteps } = resolveExportZones(
      workout(
        {
          targetType: 'ZONE',
          targetValue: 99,
          zoneReference: { type: 'POWER', name: 'Threshold' },
        },
        { targetType: 'ZONE', targetValue: 98 },
        { targetType: 'HEARTRATE', targetMin: 140, targetMax: 150 },
      ),
      zones,
    );
    expect(lostSteps).toBe(2);
    expect(out.steps[0].targets[0]).toEqual({
      targetType: 'ZONE',
      targetValue: 99,
    });
    expect(out.steps[2].targets[0]).toEqual({
      targetType: 'HEARTRATE',
      targetMin: 140,
      targetMax: 150,
    });
  });
});
