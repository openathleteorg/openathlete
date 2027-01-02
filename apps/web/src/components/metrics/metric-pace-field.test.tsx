// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { METRIC_TYPE, type UnitSystem } from '@openathlete/shared';

import { MetricForm } from './metric-form';

let unitSystem: UnitSystem = 'METRIC';

vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
vi.mock('@/hooks/use-units', () => ({ useUnits: () => ({ unitSystem }) }));
vi.mock('@/api/metric', () => ({ MetricAPI: {} }));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('Threshold pace in the metric form', () => {
  let element: HTMLDivElement;
  let root: Root;
  const onSubmit = vi.fn();

  const input = () =>
    element.querySelector<HTMLInputElement>('input[name="value"]')!;
  const alert = () => element.querySelector('[role="alert"]')?.textContent;
  const render = (value?: number) =>
    act(async () =>
      root.render(
        <MetricForm
          onSubmit={onSubmit}
          hideTypeSelector
          defaultValues={{ type: METRIC_TYPE.PACE_THRESHOLD, value }}
        />,
      ),
    );
  const type = async (value: string) => {
    // React only sees a change made through the native setter
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )!.set!;
    await act(async () => {
      setter.call(input(), value);
      input().dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  // Straight to the form, past the browser's own check of required fields
  const submit = async () => {
    await act(async () => {
      element
        .querySelector('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };

  beforeEach(() => {
    unitSystem = 'METRIC';
    onSubmit.mockReset();
    element = document.createElement('div');
    document.body.appendChild(element);
    root = createRoot(element);
  });
  afterEach(() => {
    act(() => root.unmount());
    element.remove();
  });

  it('saves a pace per km in km/h', async () => {
    await render();
    await type('3:59');
    await submit();
    expect(onSubmit.mock.calls[0][0].value).toBeCloseTo(15.063, 3);
  });

  it('saves a pace per mile in km/h', async () => {
    unitSystem = 'IMPERIAL';
    await render();
    await type('6:25');
    await submit();
    expect(onSubmit.mock.calls[0][0].value).toBeCloseTo(15.048, 3);
  });

  it.each(['3.59', '3:75', '15.06', ''])('refuses "%s"', async (text) => {
    await render();
    await type('4:00');
    await type(text);
    await submit();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(alert()).toBe('metrics_pace_invalid');
  });

  it.each(['METRIC', 'IMPERIAL'] as const)(
    'keeps the stored value when the pace is unchanged, in %s units',
    async (system) => {
      unitSystem = system;
      await render(15.06);
      expect(input().value).toBe(system === 'METRIC' ? '3:59' : '6:25');
      await submit();
      expect(onSubmit.mock.calls[0][0].value).toBe(15.06);
    },
  );
});
