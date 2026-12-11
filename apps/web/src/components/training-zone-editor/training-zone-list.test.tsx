// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TRAINING_ZONE_TYPE } from '@openathlete/shared';

import { TrainingZoneList } from './training-zone-list';

const api = vi.hoisted(() => ({ get: vi.fn(), delete: vi.fn() }));

vi.mock('@/utils/axios', () => ({ default: api, routes: {} }));
vi.mock('@/hooks/use-units', async () => {
  const { unitsFor } = await import('@/utils/units');
  return { useUnits: () => unitsFor('METRIC') };
});
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_target, key) => () => String(key) }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('TrainingZoneList', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    api.get.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('shows the zones of the given athlete, as a coach sees them', async () => {
    api.get.mockResolvedValue({
      data: [
        {
          trainingZoneId: 1,
          athleteId: 42,
          index: 0,
          type: TRAINING_ZONE_TYPE.HEARTRATE,
          name: 'Athlete Z1',
          description: null,
          color: '#22C55E',
          values: [{ min: 100, max: 130, sports: ['RUNNING'] }],
        },
      ],
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <TrainingZoneList
            athleteId={42}
            type={TRAINING_ZONE_TYPE.HEARTRATE}
          />
        </QueryClientProvider>,
      );
    });
    await vi.waitFor(() =>
      expect(container.textContent).toContain('Athlete Z1'),
    );
    expect(api.get).toHaveBeenCalledWith('/training-zone/athlete/42');
  });
});
