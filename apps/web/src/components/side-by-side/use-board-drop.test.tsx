// @vitest-environment jsdom
import { DragEndEvent } from '@dnd-kit/core';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CYCLE_KIND,
  Cycle,
  EVENT_TYPE,
  Event,
  SPORT_TYPE,
} from '@openathlete/shared';

import { useBoardDrop } from './use-board-drop';

const mocks = vi.hoisted(() => ({
  move: vi.fn(),
  plan: vi.fn(),
  undoBatch: vi.fn(),
  invalidateQueries: vi.fn(),
  cycles: [] as unknown[],
  toastMissingTargets: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));

vi.mock('sonner', () => ({ toast: mocks.toast }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));
vi.mock('@/api/event', () => ({
  EventAPI: { undoBatch: mocks.undoBatch },
  usePlanForAthletesMutation: () => ({ mutateAsync: mocks.plan }),
}));
vi.mock('@/components/calendar/hooks/use-calendar-context', () => ({
  useCalendarContext: () => ({ cycles: mocks.cycles }),
}));
vi.mock('@/components/calendar/hooks/use-shift-actions', () => ({
  useShiftActions: () => ({ move: mocks.move }),
}));
vi.mock('@/components/missing-targets/toast-missing-targets', () => ({
  toastMissingTargets: mocks.toastMissingTargets,
}));

const event = {
  eventId: 7,
  athleteId: 1,
  type: EVENT_TYPE.TRAINING,
  sport: SPORT_TYPE.CYCLING,
  name: 'Threshold',
  startDate: new Date(2026, 9, 20, 18),
  endDate: new Date(2026, 9, 20, 19),
  doneAt: new Date(2026, 9, 20, 20),
} as unknown as Event;

const trip = (athleteId: number) =>
  ({
    cycleId: athleteId,
    athleteId,
    kind: CYCLE_KIND.TRAVEL,
    name: 'Trip',
    allowedSports: [SPORT_TYPE.RUNNING],
    startDate: new Date(2026, 9, 22),
    endDate: new Date(2026, 9, 23),
  }) as unknown as Cycle;

const dropOn = (athleteId: number, day: string) =>
  ({
    active: { data: { current: { event } } },
    over: { data: { current: { cell: { athleteId, day } } } },
  }) as unknown as DragEndEvent;

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('useBoardDrop', () => {
  let root: Root;
  let drop: ReturnType<typeof useBoardDrop>;

  function Probe() {
    drop = useBoardDrop((athleteId) => (athleteId === 2 ? 'Ben' : 'Ana'));
    return null;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.plan.mockResolvedValue({ batchId: 'batch', eventIds: [8] });
    mocks.cycles = [];
    root = createRoot(document.createElement('div'));
    act(() => root.render(<Probe />));
  });
  afterEach(() => act(() => root.unmount()));

  it('moves a session within the column of its athlete', async () => {
    await drop(dropOn(1, '2026-10-22'));
    expect(mocks.move).toHaveBeenCalledExactlyOnceWith([7], 2);
    expect(mocks.plan).not.toHaveBeenCalled();
  });

  it('does nothing on its own day or outside the board', async () => {
    await drop(dropOn(1, '2026-10-20'));
    await drop({ ...dropOn(1, '2026-10-22'), over: null });
    expect(mocks.move).not.toHaveBeenCalled();
    expect(mocks.plan).not.toHaveBeenCalled();
  });

  it('copies a session to the other athlete, and undoes it', async () => {
    await drop(dropOn(2, '2026-10-22'));
    expect(mocks.move).not.toHaveBeenCalled();
    expect(mocks.plan).toHaveBeenCalledExactlyOnceWith({
      source: { kind: 'events', eventIds: [7] },
      athleteIds: [2],
      date: '2026-10-22',
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    const [message, { action }] = mocks.toast.success.mock.calls[0];
    expect(message).toContain('Threshold');
    expect(message).toContain('Ben');
    expect(mocks.toast.warning).not.toHaveBeenCalled();

    action.onClick();
    await vi.waitFor(() => expect(mocks.invalidateQueries).toHaveBeenCalled());
    expect(mocks.undoBatch).toHaveBeenCalledExactlyOnceWith('batch');
  });

  it('warns about a period of the athlete who gets the copy only', async () => {
    mocks.cycles = [trip(1)];
    act(() => root.render(<Probe />));
    await drop(dropOn(2, '2026-10-22'));
    expect(mocks.toast.warning).not.toHaveBeenCalled();

    mocks.cycles = [trip(2)];
    act(() => root.render(<Probe />));
    await drop(dropOn(2, '2026-10-22'));
    expect(mocks.toast.warning).toHaveBeenCalledOnce();
  });

  it('says why a copy was refused', async () => {
    mocks.plan.mockRejectedValue(new Error('refused'));
    mocks.toastMissingTargets.mockReturnValueOnce(true);
    await drop(dropOn(2, '2026-10-22'));
    expect(mocks.toast.error).not.toHaveBeenCalled();

    await drop(dropOn(2, '2026-10-22'));
    expect(mocks.toast.error).toHaveBeenCalledOnce();
    expect(mocks.toast.success).not.toHaveBeenCalled();
  });
});
