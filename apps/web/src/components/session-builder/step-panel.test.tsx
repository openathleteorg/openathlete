// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SPORT_TYPE,
  SWIM_STROKE,
  TRAINING_ZONE_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
} from '@openathlete/shared';

import type { BuilderStep } from './builder-state';
import { StepPanel } from './step-panel';
import type { BuilderEnv } from './use-builder-env';

const env = (sport: SPORT_TYPE): BuilderEnv => ({
  sport,
  athleteId: 1,
  zones: [],
  zonesByType: { HEARTRATE: [], POWER: [], PACE: [] },
  zoneType: TRAINING_ZONE_TYPE.PACE,
  zoneTypes: [],
  setZoneType: () => undefined,
  metrics: undefined,
  locale: 'en',
  unitSystem: 'METRIC',
});

const step = {
  uid: 'a',
  orderIndex: 0,
  stepType: WORKOUT_STEP_TYPE.STEADY,
  durationType: WORKOUT_DURATION_TYPE.DISTANCE,
  durationValue: 100,
  targets: [],
} as BuilderStep;

describe('the swimming fields of a step', () => {
  let root: Root;
  let container: HTMLDivElement;
  const dispatch = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    // Not in jsdom, and Radix opens a list with it
    Element.prototype.scrollIntoView = () => undefined;
    Element.prototype.hasPointerCapture = () => false;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    dispatch.mockReset();
    vi.unstubAllGlobals();
  });

  const render = (sport: SPORT_TYPE) =>
    act(() =>
      root.render(
        <StepPanel
          step={step}
          env={env(sport)}
          dispatch={dispatch}
          onClose={() => undefined}
          onEditAsText={() => undefined}
        />,
      ),
    );
  const enter = (element: HTMLElement) =>
    act(async () => {
      element.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
      await new Promise((resolve) => setTimeout(resolve, 30));
    });

  it('sets the stroke with the keyboard', async () => {
    render(SPORT_TYPE.SWIMMING);
    const fields = container.querySelectorAll<HTMLElement>(
      '[data-panel-swim] [role="combobox"]',
    );
    expect(fields).toHaveLength(3);

    await enter(fields[0]);
    await enter(
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
        ({ textContent }) => textContent === 'Breaststroke',
      )!,
    );

    expect(dispatch).toHaveBeenCalledWith({
      type: 'update',
      uid: 'a',
      patch: { swimStroke: SWIM_STROKE.BREASTSTROKE },
    });
  });

  it('are hidden for another sport', () => {
    render(SPORT_TYPE.RUNNING);
    expect(container.querySelector('[data-panel-swim]')).toBeNull();
  });
});
