import { SportType, TrainingZoneType } from '@openathlete/database';

import { StoredZone, planZoneSet, zoneSetError } from './zone-sets';

const { RUNNING, TRAIL_RUNNING, CYCLING } = SportType;

const set = (
  firstId: number,
  firstIndex: number,
  count: number,
  sports: SportType[],
) =>
  Array.from({ length: count }, (_, offset): StoredZone => ({
    trainingZoneId: firstId + offset,
    index: firstIndex + offset,
    values: [{ sports }],
  }));

describe('planZoneSet', () => {
  it('reuses the rows of the set with the same sports and adds the extra zones', () => {
    const zones = [...set(1, 0, 5, [RUNNING]), ...set(11, 5, 5, [CYCLING])];
    const plan = planZoneSet(zones, [RUNNING], 7);
    expect(plan.reused).toEqual([1, 2, 3, 4, 5]);
    expect(plan.created).toBe(2);
    expect(plan.surplus).toEqual([]);
    expect(plan.trimmed).toEqual([]);
    expect(plan.order).toEqual([
      ...[1, 2, 3, 4, 5].map((zoneId) => ({ zoneId })),
      { created: 0 },
      { created: 1 },
      ...[11, 12, 13, 14, 15].map((zoneId) => ({ zoneId })),
    ]);
  });

  it('deletes the surplus rows when the set gets fewer zones', () => {
    const plan = planZoneSet(set(1, 0, 7, [CYCLING]), [CYCLING], 5);
    expect(plan.reused).toEqual([1, 2, 3, 4, 5]);
    expect(plan.surplus).toEqual([6, 7]);
  });

  it('matches sports whatever their order', () => {
    const zones = set(1, 0, 3, [TRAIL_RUNNING, RUNNING]);
    expect(planZoneSet(zones, [RUNNING, TRAIL_RUNNING], 3).reused).toEqual([
      1, 2, 3,
    ]);
  });

  it('takes the sports from the set that covers every sport', () => {
    const plan = planZoneSet(set(1, 0, 5, []), [RUNNING], 5);
    expect(plan.reused).toEqual([]);
    expect(plan.created).toBe(5);
    expect(plan.trimmed).toHaveLength(1);
    expect(plan.trimmed[0].zoneIds).toEqual([1, 2, 3, 4, 5]);
    expect(plan.trimmed[0].sports).not.toContain(RUNNING);
    expect(plan.trimmed[0].sports).toContain(CYCLING);
    expect(plan.order.at(-1)).toEqual({ created: 4 });
  });

  it('deletes a set left without sports', () => {
    const zones = [
      ...set(1, 0, 3, [RUNNING, TRAIL_RUNNING]),
      ...set(11, 3, 3, [CYCLING]),
    ];
    const plan = planZoneSet(zones, [RUNNING, CYCLING], 3);
    expect(plan.created).toBe(3);
    expect(plan.removed).toEqual([
      { zoneIds: [11, 12, 13], sports: [CYCLING] },
    ]);
    expect(plan.trimmed).toEqual([
      { zoneIds: [1, 2, 3], sports: [TRAIL_RUNNING] },
    ]);
  });
});

describe('zoneSetError', () => {
  it('refuses limits no athlete reaches', () => {
    expect(
      zoneSetError(TrainingZoneType.HEARTRATE, [{ min: 150, max: 100000 }]),
    ).toContain('300');
    expect(
      zoneSetError(TrainingZoneType.POWER, [{ min: 400, max: 3500 }]),
    ).toContain('3000');
    expect(
      zoneSetError(TrainingZoneType.PACE, [{ min: 5, max: 90 }]),
    ).toContain('60');
    expect(
      zoneSetError(TrainingZoneType.POWER, [{ min: 400, max: 3000 }]),
    ).toBeNull();
  });

  it('accepts rising zones that touch', () => {
    expect(
      zoneSetError(TrainingZoneType.HEARTRATE, [
        { min: 0, max: 140 },
        { min: 140, max: 160 },
      ]),
    ).toBeNull();
  });

  it('refuses overlapping or unordered zones', () => {
    expect(
      zoneSetError(TrainingZoneType.POWER, [
        { min: 0, max: 200 },
        { min: 150, max: 250 },
      ]),
    ).toMatch(/Zone 2 overlaps zone 1/);
  });

  it('reads pace zones from the slowest', () => {
    const slowFirst = [
      { min: 5.5, max: 7 },
      { min: 5, max: 5.5 },
    ];
    expect(zoneSetError(TrainingZoneType.PACE, slowFirst)).toBeNull();
    expect(
      zoneSetError(TrainingZoneType.PACE, [...slowFirst].reverse()),
    ).toMatch(/from the slowest/);
  });

  it('refuses a min above its max, and empty or oversized sets', () => {
    expect(
      zoneSetError(TrainingZoneType.POWER, [{ min: 200, max: 100 }]),
    ).toMatch(/min must be below max/);
    expect(zoneSetError(TrainingZoneType.POWER, [])).toMatch(/1 to 10/);
    expect(
      zoneSetError(
        TrainingZoneType.POWER,
        Array.from({ length: 11 }, (_, i) => ({
          min: i * 10,
          max: i * 10 + 5,
        })),
      ),
    ).toMatch(/1 to 10/);
  });
});
