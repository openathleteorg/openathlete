// @vitest-environment jsdom
import { unitsFor } from '@/utils/units';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SPORT_TYPE,
  TRAINING_ZONE_TYPE,
  type TrainingZone,
  type TrainingZoneValue,
  type UnitSystem,
  WORKOUT_TARGET_TYPE,
  type WorkoutStepTargetDto,
} from '@openathlete/shared';

import { TargetBadge } from './target-badge';

vi.mock('@/paraglide/messages', () => {
  const m = new Proxy(
    {},
    {
      get: (_target, key) =>
        typeof key === 'symbol' || key === 'then'
          ? undefined
          : () => String(key),
    },
  );
  return { m };
});

type Zone = TrainingZone & { values: TrainingZoneValue[] };
const state: { zones: Zone[]; unitSystem: UnitSystem } = {
  zones: [],
  unitSystem: 'METRIC',
};

vi.mock('@/api/athlete', () => ({
  useGetMyAthleteQuery: () => ({ data: { athleteId: 1 } }),
}));
vi.mock('@/api/metric/metric.hooks', () => ({
  useGetLatestMetricsQuery: () => ({ data: {} }),
}));
vi.mock('@/hooks/use-training-zones', () => ({
  useAthleteTrainingZones: () => ({ zones: state.zones, isLoading: false }),
}));
vi.mock('@/hooks/use-units', () => ({
  useUnits: () => unitsFor(state.unitSystem),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function zone(type: TRAINING_ZONE_TYPE, min: number, max: number): Zone {
  return {
    trainingZoneId: 7,
    athleteId: 1,
    type,
    name: 'Zone 2',
    index: 1,
    color: 'green',
    values: [{ min, max, sports: [] }],
  } as unknown as Zone;
}

const target: WorkoutStepTargetDto = {
  targetType: WORKOUT_TARGET_TYPE.ZONE,
  targetValue: 7,
} as WorkoutStepTargetDto;

describe('TargetBadge', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    state.unitSystem = 'METRIC';
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (
    showAbsoluteValues: boolean,
    sport = SPORT_TYPE.RUNNING,
    shown = target,
  ) => {
    act(() =>
      root.render(
        <TargetBadge
          target={shown}
          sport={sport}
          showTooltip={false}
          showAbsoluteValues={showAbsoluteValues}
        />,
      ),
    );
    return container.querySelector('[data-target-type]');
  };

  it("shows the athlete's heart rate bounds beside the zone name", () => {
    state.zones = [zone(TRAINING_ZONE_TYPE.HEARTRATE, 132, 142)];
    const badge = render(true);
    expect(badge?.textContent).toBe('Zone 2 · 132–142 bpm');
    expect(badge?.getAttribute('data-zone-min')).toBe('132');
    expect(badge?.getAttribute('data-zone-max')).toBe('142');
  });

  it('shows power bounds in watts', () => {
    state.zones = [zone(TRAINING_ZONE_TYPE.POWER, 180, 220)];
    expect(render(true, SPORT_TYPE.CYCLING)?.textContent).toBe(
      'Zone 2 · 180–220 W',
    );
  });

  it("shows pace bounds in the user's units, faster first", () => {
    state.zones = [zone(TRAINING_ZONE_TYPE.PACE, 5.5, 5)];
    expect(render(true)?.textContent).toBe('Zone 2 · 5:00–5:30/km');
    state.unitSystem = 'IMPERIAL';
    expect(render(true)?.textContent).toBe('Zone 2 · 8:03–8:51/mi');
  });

  it('shows the name only without absolute values', () => {
    state.zones = [zone(TRAINING_ZONE_TYPE.HEARTRATE, 132, 142)];
    expect(render(false)?.textContent).toBe('Zone 2');
  });

  it('shows no range for a percentage target that lost its metric', () => {
    const legacy = {
      targetType: WORKOUT_TARGET_TYPE.POWER,
      targetMin: 0.85,
      targetMax: 0.95,
    } as WorkoutStepTargetDto;
    expect(render(true, SPORT_TYPE.CYCLING, legacy)?.textContent).toBe(
      'workout_target_needs_metric',
    );
  });
});
