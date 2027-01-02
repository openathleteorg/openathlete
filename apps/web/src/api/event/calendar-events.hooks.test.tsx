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

const read = vi.mocked(EventAPI.getMyEvents);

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
  read.mockReset();
  read
    .mockResolvedValueOnce([event(1)])
    .mockResolvedValueOnce([event(2)])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([event(3)]);
  client.setQueryData(other, []);
  const container = document.createElement('div');
  let root = createRoot(container);
  function Probe({
    athleteId,
    from,
    until,
  }: {
    athleteId: number;
    from: Date;
    until: Date;
  }) {
    const { data } = useCalendarEventsQuery(true, athleteId, from, until, {
      cacheByMonth: true,
    });
    return <span>{data?.map((e) => e.eventId).join(',') ?? 'pending'}</span>;
  }
  const mount = async (
    athleteId: number,
    expected: string,
    until = end,
    from = start,
  ) => {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Probe athleteId={athleteId} from={from} until={until} />
        </QueryClientProvider>,
      ),
    );
    await vi.waitFor(() => expect(container.textContent).toBe(expected));
  };
  try {
    await mount(1, '1');
    expect(read).toHaveBeenCalledExactlyOnceWith(
      true,
      1,
      start,
      end,
      true,
      expect.any(AbortSignal),
    );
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
    expect(read).toHaveBeenLastCalledWith(
      true,
      1,
      december,
      decemberEnd,
      true,
      expect.any(AbortSignal),
    );
    await act(async () => {
      resolveDecember([
        { ...event(4), startDate: december, endDate: decemberEnd },
      ]);
    });
    await vi.waitFor(() => expect(container.textContent).toBe('3,4'));
    expect(read).toHaveBeenCalledTimes(5);

    // Navigate backwards twice before the first request finishes.
    const month = (offset: number) => new Date(2026, offset, 1);
    const monthEnd = (offset: number) =>
      new Date(2026, offset + 1, 0, 0, 0, 0, -1);
    let resolveOld!: (events: Event[]) => void;
    let resolvePrevious!: (events: Event[]) => void;
    let resolveNext!: (events: Event[]) => void;
    read.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveOld = resolve;
      }),
    );
    await mount(1, 'pending', monthEnd(9), month(7));
    const oldSignal = read.mock.calls.at(-1)?.[5];
    expect(oldSignal?.aborted).toBe(false);

    read
      .mockResolvedValueOnce([
        { ...event(5), startDate: month(7), endDate: monthEnd(7) },
      ])
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolvePrevious = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveNext = resolve;
        }),
      );
    await mount(1, '5', monthEnd(8), month(6));
    expect(oldSignal?.aborted).toBe(true);
    expect(read.mock.calls.slice(5).map((call) => call[2])).toEqual([
      month(8),
      month(7),
      month(6),
      month(8),
    ]);
    // Leave before the neighbours load, then return to the same range.
    const neighbourSignal = read.mock.calls.at(-1)?.[5];
    await mount(1, '3');
    expect(neighbourSignal?.aborted).toBe(true);
    await act(async () => {
      resolveOld([{ ...event(6), startDate: month(8), endDate: monthEnd(8) }]);
      resolvePrevious([]);
      resolveNext([]);
    });
    read
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { ...event(7), startDate: month(8), endDate: monthEnd(8) },
      ]);
    await mount(1, '5,7', monthEnd(8), month(6));
    expect(read.mock.calls.slice(9).map((call) => call[2])).toEqual([
      month(6),
      month(8),
    ]);
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});
