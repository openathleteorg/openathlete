// @vitest-environment jsdom
import { unitsFor } from '@/utils/units';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WORKOUT_TARGET_TYPE } from '@openathlete/shared';

import { TargetForm } from './target-form';

vi.mock('@/api/athlete', () => ({
  useGetMyAthleteQuery: () => ({ data: { athleteId: 1 } }),
}));
vi.mock('@/api/metric/metric.hooks', () => ({
  useGetLatestMetricsQuery: () => ({ data: { FTP_CYCLING: { value: 200 } } }),
}));
vi.mock('@/hooks/use-units', () => ({ useUnits: () => unitsFor('METRIC') }));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('workout target ranges', () => {
  let root: Root;
  let container: HTMLDivElement;
  const submit = vi.fn();

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    submit.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function save(min: number | null, max: number | null) {
    await act(async () => {
      root.render(
        <TargetForm
          initialValues={{
            targetType: WORKOUT_TARGET_TYPE.POWER,
            metricType: 'FTP_CYCLING',
            targetMin: min,
            targetMax: max,
          }}
          onSubmit={submit}
        />,
      );
    });
    await act(async () => {
      container.querySelector('form')!.requestSubmit();
    });
  }

  it.each([
    [0.56, 0.28],
    [0.3, 0.3],
    [null, 0.55],
    [0, null],
  ])('blocks an invalid FTP range (%s, %s)', async (min, max) => {
    await save(min, max);
    expect(submit).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'target_form_range_invalid',
    );
  });

  it('keeps zero as a valid lower bound and submits the stored fractions', async () => {
    await save(0, 0.55);
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ targetMin: 0, targetMax: 0.55 }),
    );
  });
});
