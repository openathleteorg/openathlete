// @vitest-environment jsdom
import { type ReactNode, act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SPORT_TYPE } from '@openathlete/shared';

import { EnduranceSection } from './endurance-section';

vi.mock('@/api/statistics', () => ({
  useStatisticsDurabilityQuery: () => ({
    data: {
      outings: [
        { kind: 'DRIFT_PACE', hours: 1, percent: 5 },
        { kind: 'DRIFT_GROUND_CONTACT', hours: 1, percent: 10 },
      ],
      series: [],
    },
  }),
}));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_target, key) => (params?: Record<string, unknown>) =>
        [String(key), ...Object.values(params ?? {})].join(' '),
    },
  ),
}));
vi.mock('../ui/chart', () => ({ ChartContainer: () => null }));
vi.mock('./metric-info', () => ({
  MetricInfo: ({ metric }: { metric: string }) => (
    <span data-testid="metric-info">{metric}</span>
  ),
}));
vi.mock('./stat-section', () => ({
  StatSection: ({ children }: { children: (visible: boolean) => ReactNode }) =>
    children(true),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('EnduranceSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('offers ground contact drift with its own estimate information', () => {
    act(() =>
      root.render(
        <EnduranceSection
          athleteId={1}
          period={null}
          sport={SPORT_TYPE.RUNNING}
        />,
      ),
    );
    const tabs = [
      ...container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    ];
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'statistics_drift_pace',
      'statistics_drift_ground_contact',
    ]);
    expect(
      container.querySelector('[data-testid="metric-info"]')?.textContent,
    ).toBe('drift');
    act(() => tabs[1].click());
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(
      container.querySelector('[data-testid="metric-info"]')?.textContent,
    ).toBe('groundContactDrift');
  });
});
