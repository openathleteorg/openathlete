// @vitest-environment jsdom
import { DragEndEvent } from '@dnd-kit/core';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EVENT_TYPE, Event } from '@openathlete/shared';

import { useBoardDrop } from './use-board-drop';

const move = vi.hoisted(() => vi.fn());

vi.mock('@/components/calendar/hooks/use-shift-actions', () => ({
  useShiftActions: () => ({ move }),
}));

const event = {
  eventId: 7,
  athleteId: 1,
  type: EVENT_TYPE.TRAINING,
  name: 'Threshold',
  startDate: new Date(2026, 9, 20, 18),
  endDate: new Date(2026, 9, 20, 19),
} as unknown as Event;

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
    drop = useBoardDrop();
    return null;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    root = createRoot(document.createElement('div'));
    act(() => root.render(<Probe />));
  });
  afterEach(() => act(() => root.unmount()));

  it('moves a session within the column of its athlete', async () => {
    await drop(dropOn(1, '2026-10-22'));
    expect(move).toHaveBeenCalledExactlyOnceWith([7], 2);
  });

  it('moves nothing onto the other athlete, its own day or nowhere', async () => {
    await drop(dropOn(2, '2026-10-22'));
    await drop(dropOn(1, '2026-10-20'));
    await drop({ ...dropOn(1, '2026-10-22'), over: null });
    expect(move).not.toHaveBeenCalled();
  });
});
