// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

import { Event } from '@openathlete/shared';

import { BoardDialogs } from './board-dialogs';

vi.mock('@/components/calendar/calendar-event-details.dialog', () => ({
  CalendarEventDetailsDialog: () => <div role="dialog" />,
}));
vi.mock('@/components/create-event-dialog', () => ({
  CreateEventDialog: () => null,
  isDialogEvent: () => true,
}));
vi.mock(
  '@/components/create-event-from-template-dialog/create-event-from-template.dialog',
  () => ({ CreateEventFromTemplateDialog: () => null }),
);

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const board = (events: Event[], onClose: () => void) => (
  <BoardDialogs
    action={{ athleteId: 1, kind: 'open', eventId: 7 }}
    events={events}
    cycles={[]}
    onOpen={vi.fn()}
    onClose={onClose}
  />
);

it('closes a session that leaves the weeks shown, so it does not reopen', () => {
  const onClose = vi.fn();
  const session = { eventId: 7 } as Event;
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() => root.render(board([session], onClose)));
  expect(container.querySelector('[role=dialog]')).not.toBeNull();
  expect(onClose).not.toHaveBeenCalled();

  act(() => root.render(board([], onClose)));
  expect(container.querySelector('[role=dialog]')).toBeNull();
  expect(onClose).toHaveBeenCalledOnce();
  act(() => root.unmount());
});
