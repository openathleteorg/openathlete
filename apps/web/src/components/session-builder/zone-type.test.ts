// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import type { WorkoutTextZone } from '@openathlete/shared';
import {
  SPORT_TYPE,
  TRAINING_ZONE_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import type { ZoneInfo, ZonesByType } from '../workout/workout-profile';
import {
  pickZoneType,
  readZoneType,
  replaceTargets,
  storeZoneType,
  toggleZoneTarget,
  zoneTypesFor,
} from './zone-type';

const HR = TRAINING_ZONE_TYPE.HEARTRATE;
const PACE = TRAINING_ZONE_TYPE.PACE;
const POWER = TRAINING_ZONE_TYPE.POWER;

function athlete(types: TRAINING_ZONE_TYPE[]) {
  const zonesByType: ZonesByType = { [HR]: [], [PACE]: [], [POWER]: [] };
  const zones: WorkoutTextZone[] = [];
  types.forEach((type, offset) => {
    zonesByType[type] = Array.from({ length: 5 }, (_, index) => ({
      id: 100 * (offset + 1) + index,
      index,
      name: `Z${index + 1}`,
      color: 'var(--zone)',
      min: 0,
      max: 0,
    })) as ZoneInfo[];
    zones.push(
      ...zonesByType[type].map((zone) => ({
        trainingZoneId: zone.id,
        type,
        index: zone.index,
        name: zone.name,
      })),
    );
  });
  return { zonesByType, zones };
}

afterEach(() => localStorage.clear());

describe('zoneTypesFor', () => {
  it('offers the zone types the athlete has, the default one first', () => {
    const { zonesByType, zones } = athlete([PACE, HR]);
    expect(zoneTypesFor(SPORT_TYPE.RUNNING, zonesByType, zones)).toEqual([
      HR,
      PACE,
    ]);
    expect(zoneTypesFor(SPORT_TYPE.SWIMMING, zonesByType, zones)).toEqual([
      PACE,
      HR,
    ]);
  });

  it('offers nothing to switch to with one type of zones', () => {
    const { zonesByType, zones } = athlete([HR]);
    expect(zoneTypesFor(SPORT_TYPE.RUNNING, zonesByType, zones)).toEqual([HR]);
    const none = athlete([]);
    expect(
      zoneTypesFor(SPORT_TYPE.RUNNING, none.zonesByType, none.zones),
    ).toEqual([]);
  });
});

describe('pickZoneType', () => {
  const { zones } = athlete([HR, PACE]);

  it('shows the default type until another is picked', () => {
    expect(pickZoneType(SPORT_TYPE.RUNNING, zones, [HR, PACE], null)).toBe(HR);
  });

  it('shows the picked type while the athlete has it', () => {
    expect(pickZoneType(SPORT_TYPE.RUNNING, zones, [HR, PACE], PACE)).toBe(
      PACE,
    );
    // Another athlete, without power zones, gets the default
    expect(pickZoneType(SPORT_TYPE.RUNNING, zones, [HR, PACE], POWER)).toBe(HR);
  });
});

describe('remembered zone type', () => {
  it('is remembered per sport', () => {
    storeZoneType(SPORT_TYPE.RUNNING, PACE);
    expect(readZoneType(SPORT_TYPE.RUNNING)).toBe(PACE);
    expect(readZoneType(SPORT_TYPE.CYCLING)).toBeNull();
  });

  it('ignores a value it did not write', () => {
    localStorage.setItem('openathlete.builder.zoneType.RUNNING', 'SPEED');
    expect(readZoneType(SPORT_TYPE.RUNNING)).toBeNull();
  });
});

describe('toggleZoneTarget', () => {
  const { zones } = athlete([HR, PACE, POWER]);
  const zone = (id: number) => ({
    targetType: WORKOUT_TARGET_TYPE.ZONE,
    targetValue: id,
  });
  const cadence = {
    targetType: WORKOUT_TARGET_TYPE.CADENCE,
    targetMin: 170,
    targetMax: 180,
  };

  it('replaces a zone of another type and keeps the other targets', () => {
    // A heart rate Z4 becomes a pace Z4 once the row shows paces
    expect(toggleZoneTarget([zone(103), cadence], 203, zones)).toEqual([
      zone(203),
      cadence,
    ]);
  });

  it('replaces explicit FTP power while retaining cadence', () => {
    const power = {
      targetType: WORKOUT_TARGET_TYPE.POWER,
      targetMin: 100,
      targetMax: 200,
    };
    expect(toggleZoneTarget([power, cadence], 301, zones)).toEqual([
      zone(301),
      cadence,
    ]);
  });

  it('clears the zone the step already has', () => {
    expect(toggleZoneTarget([zone(203), cadence], 203, zones)).toEqual([
      cadence,
    ]);
  });

  it('drops "open" once the step aims at a zone', () => {
    expect(
      toggleZoneTarget([{ targetType: WORKOUT_TARGET_TYPE.OPEN }], 101, zones),
    ).toEqual([zone(101)]);
  });
});

describe('replaceTargets', () => {
  const { zones } = athlete([HR, PACE, POWER]);
  it('replaces the pace and keeps the heart rate zone', () => {
    const hrZone = { targetType: WORKOUT_TARGET_TYPE.ZONE, targetValue: 103 };
    const oldPace = { targetType: WORKOUT_TARGET_TYPE.PACE, targetValue: 3.5 };
    const newPace = {
      targetType: WORKOUT_TARGET_TYPE.PACE,
      targetMin: 3.7037,
      targetMax: 3.8462,
    };
    expect(replaceTargets([hrZone, oldPace], [newPace], zones)).toEqual([
      hrZone,
      newPace,
    ]);
  });

  it('keeps the order, as a watch follows the first target', () => {
    const watts = (targetValue: number) => ({
      targetType: WORKOUT_TARGET_TYPE.POWER,
      targetValue,
    });
    const cadence = {
      targetType: WORKOUT_TARGET_TYPE.CADENCE,
      targetValue: 90,
    };
    expect(replaceTargets([watts(200), cadence], [watts(210)], zones)).toEqual([
      watts(210),
      cadence,
    ]);
    expect(replaceTargets([watts(200)], [cadence], zones)).toEqual([
      watts(200),
      cadence,
    ]);
  });

  it('replaces a zone of the same variable, including copied zone references', () => {
    const powerZone = {
      targetType: WORKOUT_TARGET_TYPE.ZONE,
      targetValue: 999,
      zoneReference: { type: POWER, name: 'Z2' },
    };
    const cadence = {
      targetType: WORKOUT_TARGET_TYPE.CADENCE,
      targetValue: 90,
    };
    const power = { targetType: WORKOUT_TARGET_TYPE.POWER, targetValue: 120 };
    expect(replaceTargets([powerZone, cadence], [power], zones)).toEqual([
      power,
      cadence,
    ]);
    expect(replaceTargets([power, cadence], [powerZone], zones)).toEqual([
      powerZone,
      cadence,
    ]);
  });
});
