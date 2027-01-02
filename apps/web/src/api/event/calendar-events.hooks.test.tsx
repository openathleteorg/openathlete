// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

import type { Event } from '@openathlete/shared';

import { useCalendarEventsQuery } from './calendar-events.hooks';
import { calendarMonthKey } from './calendar-month-cache';
import { EventAPI } from './event.api';

vi.mock('@/utils/offline-snapshot', () => ({ offlineEvents: () => undefined }));
vi.mock('./event.api', () => ({ EventAPI: { getMyEvents: vi.fn() } }));

it('reuses months within a visit and reads fresh events when reopening or switching athletes', async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: 300000, retry: false } },
  });
  const start = new Date(2026, 10, 1);
  const end = new Date(2026, 11, 1, 0, 0, 0, -1);
  const other = calendarMonthKey(
    true,
    2,
    { startDate: start, endDate: end },
    'calendar-summary',
  );
  const event = (eventId: number) =>
    ({
      athleteId: 1,
      eventId,
      startDate: start,
      endDate: end,
      updatedAt: start,
    }) as Event;
  const read = vi.mocked(EventAPI.getMyEvents);
  read
    .mockResolvedValueOnce([event(1)])
    .mockResolvedValueOnce([event(2)])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([event(3)]);
  client.setQueryData(other, []);
  const container = document.createElement('div');
  let root = createRoot(container);
  function Probe({ athleteId, until }: { athleteId: number; until: Date }) {
    const { data } = useCalendarEventsQuery(true, athleteId, start, until, {
      cacheByMonth: true,
    });
    return <span>{data?.map((e) => e.eventId).join(',') ?? 'pending'}</span>;
  }
  const mount = async (athleteId: number, expected: string, until = end) => {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Probe athleteId={athleteId} until={until} />
        </QueryClientProvider>,
      ),
    );
    await vi.waitFor(() => expect(container.textContent).toBe(expected));
  };
  try {
    await mount(1, '1');
    expect(read).toHaveBeenCalledExactlyOnceWith(true, 1, start, end, true);
    expect(client.getQueryData(other)).toEqual([]);
    await act(async () => root.unmount());
    root = createRoot(container);
    await mount(1, '2');
    await mount(2, '');
    await mount(1, '3');
    expect(read).toHaveBeenCalledTimes(4);

    const december = new Date(2026, 11, 1);
    const decemberEnd = new Date(2027, 0, 1, 0, 0, 0, -1);
    let resolveDecember!: (events: Event[]) => void;
    read.mockReturnValueOnce(
      new Promise<Event[]>((resolve) => {
        resolveDecember = resolve;
      }),
    );
    await mount(1, '3', decemberEnd);
    expect(read).toHaveBeenLastCalledWith(true, 1, december, decemberEnd, true);
    await act(async () => {
      resolveDecember([
        { ...event(4), startDate: december, endDate: decemberEnd },
      ]);
    });
    await vi.waitFor(() => expect(container.textContent).toBe('3,4'));
    expect(read).toHaveBeenCalledTimes(5);
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});
