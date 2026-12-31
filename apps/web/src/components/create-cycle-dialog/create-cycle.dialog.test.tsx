// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CYCLE_KIND, Cycle, SPORT_TYPE } from '@openathlete/shared';

import { CreateCycleDialog } from './create-cycle.dialog';

const { create, update } = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
}));
vi.mock('@/api/cycle', () => ({
  useCreateCycleMutation: () => ({ mutate: create, isPending: false }),
  useUpdateCycleMutation: () => ({ mutate: update, isPending: false }),
}));
vi.mock('@/api/user', () => ({
  useGetMeQuery: () => ({
    data: { athlete: { athleteId: 7 }, practicedSports: ['ROLLER_SKI'] },
  }),
}));
vi.mock('../calendar/hooks/use-calendar-context', () => ({
  useCalendarContext: () => ({ athleteId: 7 }),
}));
vi.mock('posthog-js/react', () => ({ usePostHog: () => undefined }));
// Every message renders as its key
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_target, key) => () => String(key) }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => {};

describe('CreateCycleDialog', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    create.mockClear();
    update.mockClear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const open = (cycle?: Cycle) =>
    act(async () =>
      root.render(
        cycle ? (
          <CreateCycleDialog open onClose={vi.fn()} cycle={cycle} />
        ) : (
          <CreateCycleDialog
            open
            onClose={vi.fn()}
            startDate={new Date(2026, 9, 15)}
            endDate={new Date(2026, 9, 17)}
          />
        ),
      ),
    );
  const click = (selector: string, text: string) =>
    act(async () => {
      const found = [...document.querySelectorAll<HTMLElement>(selector)].find(
        (element) => element.textContent?.trim() === text,
      );
      if (!found) throw new Error(`No ${selector} "${text}"`);
      found.click();
    });
  const trip = {
    cycleId: 3,
    name: 'Trip',
    description: '',
    kind: CYCLE_KIND.TRAVEL,
    startDate: new Date(2026, 9, 15),
    endDate: new Date(2026, 9, 17, 23, 59),
    allowedSports: [SPORT_TYPE.RUNNING],
  } as unknown as Cycle;

  it('asks for the sports of a period without training only', async () => {
    await open();
    expect(document.querySelector('[data-period-sports]')).toBeNull();
    await click('[role=radio]', 'cycle_kind_travel');
    expect(document.querySelector('[data-period-sports]')).not.toBeNull();
    await click('button', 'create');
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'TRAVEL', allowedSports: [] }),
    );
  });

  it('wants at least one sport, then saves it', async () => {
    await open();
    await click('[role=radio]', 'cycle_kind_travel');
    await click('[role=radio]', 'cycle_only_sports');
    await click('button', 'create');
    expect(create).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('cycle_only_sports_required');

    await click('[role=combobox]', 'select_sports');
    // The sports the athlete practises come first
    expect(document.querySelector('[role=option]')?.textContent).toContain(
      'sport_roller_ski',
    );
    await click('[role=option]', 'sport_roller_ski');
    await click('button', 'create');
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ allowedSports: ['ROLLER_SKI'] }),
    );
  });

  it('opens on the sports of the period, and clears them', async () => {
    await open(trip);
    await click('[role=radio]', 'cycle_no_training');
    await click('button', 'save');
    expect(update).toHaveBeenCalledWith({
      cycleId: 3,
      body: expect.objectContaining({ kind: 'TRAVEL', allowedSports: [] }),
    });
  });
});
