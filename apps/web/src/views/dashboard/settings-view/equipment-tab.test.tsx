// @vitest-environment jsdom
import { unitsFor } from '@/utils/units';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EQUIPMENT_TYPE, Equipment, SPORT_TYPE } from '@openathlete/shared';

import { EquipmentTab } from './equipment-tab';

const api = vi.hoisted(() => ({
  getMyEquipment: vi.fn(),
  createEquipment: vi.fn(),
  updateEquipment: vi.fn(),
  deleteEquipment: vi.fn(),
}));
vi.mock('@/api/equipment/equipment.api', () => ({ EquipmentAPI: api }));
vi.mock('@/hooks/use-units', () => ({ useUnits: () => unitsFor('METRIC') }));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const gear = (
  equipmentId: number,
  name: string,
  retiredAt: string | null,
): Equipment =>
  ({
    equipmentId,
    name,
    type: EQUIPMENT_TYPE.SHOE,
    sports: [SPORT_TYPE.RUNNING],
    isDefault: false,
    totalDistance: 0,
    retiredAt,
  }) as unknown as Equipment;

describe('Equipment settings', () => {
  let element: HTMLDivElement;
  let root: Root;
  let cache: QueryClient;
  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={cache}>
          <EquipmentTab />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
  const button = (label: string) =>
    element.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const click = async (target: HTMLElement) => {
    await act(async () => target.click());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };

  beforeEach(() => {
    vi.resetAllMocks();
    api.getMyEquipment.mockResolvedValue([
      gear(1, 'Novablast', null),
      gear(2, 'Pegasus', '2026-11-01T00:00:00.000Z'),
    ]);
    api.updateEquipment.mockResolvedValue({});
    cache = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    element = document.createElement('div');
    root = createRoot(element);
  });
  afterEach(() => {
    act(() => root.unmount());
    cache.clear();
  });

  it('lists retired gear in its own section, after the gear in use', async () => {
    await render();
    const sections = [...element.querySelectorAll('section')];
    expect(sections).toHaveLength(2);
    expect(sections[0].textContent).toContain('Novablast');
    expect(sections[0].textContent).not.toContain('Pegasus');
    expect(sections[1].textContent).toContain('retired_equipment');
    expect(sections[1].textContent).toContain('Pegasus');
  });

  it('retires gear in use and restores retired gear', async () => {
    await render();
    expect(button('restore_equipment Novablast')).toBeNull();
    expect(button('retire_equipment Pegasus')).toBeNull();

    await click(button('retire_equipment Novablast')!);
    expect(api.updateEquipment).toHaveBeenCalledWith(
      { id: 1, body: { retired: true } },
      expect.anything(),
    );

    await click(button('restore_equipment Pegasus')!);
    expect(api.updateEquipment).toHaveBeenCalledWith(
      { id: 2, body: { retired: false } },
      expect.anything(),
    );
  });

  it('says so when retiring fails', async () => {
    api.updateEquipment.mockRejectedValue(new Error('synthetic failure'));
    await render();
    await click(button('retire_equipment Novablast')!);
    expect(toast.error).toHaveBeenCalledWith('equipment_update_failed');
  });

  it('shows no retired section while nothing is retired', async () => {
    api.getMyEquipment.mockResolvedValue([gear(1, 'Novablast', null)]);
    await render();
    expect(element.querySelectorAll('section')).toHaveLength(1);
    expect(element.textContent).not.toContain('retired_equipment');
  });
});
