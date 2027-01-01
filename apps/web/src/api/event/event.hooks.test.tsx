// @vitest-environment jsdom
import { athleteKeys } from '@/api/athlete/athlete.keys';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import type { Event, EventTemplate } from '@openathlete/shared';

import { EventTemplateAPI } from '../event-template/event-template.api';
import { useUseEventTemplateMutation } from '../event-template/event-template.hooks';
import { EventAPI } from './event.api';
import {
  useCreateEventMutation,
  useDuplicateEventMutation,
} from './event.hooks';
import { eventKeys } from './event.keys';

vi.mock('./event.api', () => ({
  EventAPI: { createEvent: vi.fn(), duplicateEvent: vi.fn() },
}));

vi.mock('../event-template/event-template.api', () => ({
  EventTemplateAPI: { useEventTemplate: vi.fn() },
}));

describe('useCreateEventMutation', () => {
  it("calls the caller's onError when the API refuses the event", async () => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    const refusal = new Error('422');
    vi.mocked(EventAPI.createEvent).mockRejectedValue(refusal);
    const onError = vi.fn();
    let mutate: ReturnType<typeof useCreateEventMutation>['mutate'];
    function Probe() {
      mutate = useCreateEventMutation({ onError }).mutate;
      return null;
    }
    const root = createRoot(document.createElement('div'));
    act(() =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <Probe />
        </QueryClientProvider>,
      ),
    );

    await act(async () => {
      mutate({
        startDate: new Date('2026-12-01T10:00:00Z'),
        endDate: new Date('2026-12-01T11:00:00Z'),
      } as Parameters<typeof EventAPI.createEvent>[0]);
    });

    expect(onError).toHaveBeenCalledWith(
      refusal,
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
    act(() => root.unmount());
  });
});

describe('calendar cache writes', () => {
  it.each(['create', 'template', 'duplicate'] as const)(
    'keeps %s in the target athlete’s lists during optimistic and confirmed writes',
    async (action) => {
      (
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
      ).IS_REACT_ACT_ENVIRONMENT = true;
      const client = new QueryClient();
      const start = new Date(2026, 11, 1);
      const end = new Date(2026, 11, 31);
      const own = [
        eventKeys.getMyEvents,
        undefined,
        undefined,
        start,
        end,
        'calendar-summary',
        'calendar-range',
      ];
      const list = (id: number, kind: string) => [
        eventKeys.getMyEvents,
        true,
        id,
        start,
        end,
        'calendar-summary',
        kind,
      ];
      const target = list(1, 'calendar-range');
      const month = list(1, 'calendar-month');
      const other = list(2, 'calendar-range');
      const otherMonth = list(2, 'calendar-month');
      const event = {
        eventId: 12,
        athleteId: 1,
        startDate: start,
        endDate: end,
      } as Event;
      const source = { ...event, eventId: 11 };
      const initial = action === 'duplicate' ? [source] : [];
      client.setQueryData([athleteKeys.getMyAthlete], { athleteId: 3 });
      for (const key of [own, other, otherMonth]) client.setQueryData(key, []);
      for (const key of [target, month]) client.setQueryData(key, initial);
      let resolve: (value: Event) => void;
      const request = new Promise<Event>((done) => {
        resolve = done;
      });
      vi.mocked(EventAPI.createEvent).mockReturnValue(request);
      vi.mocked(EventTemplateAPI.useEventTemplate).mockReturnValue(request);
      vi.mocked(EventAPI.duplicateEvent).mockReturnValue(request);
      let submit: () => Promise<Event>;
      function Probe() {
        const create = useCreateEventMutation();
        const template = useUseEventTemplateMutation();
        const duplicate = useDuplicateEventMutation();
        submit = () => {
          if (action === 'template')
            return template.mutateAsync({
              eventTemplateId: 1,
              body: { athleteId: 1, startDate: start, endDate: end },
              template: { event: { ...source, athleteId: 2 } } as EventTemplate,
            });
          if (action === 'duplicate')
            return duplicate.mutateAsync({ eventId: 11 });
          return create.mutateAsync({
            athleteId: 1,
            startDate: start,
            endDate: end,
          } as Parameters<typeof EventAPI.createEvent>[0]);
        };
        return null;
      }
      const root = createRoot(document.createElement('div'));
      const check = (confirmed: boolean) => {
        for (const key of [own, other, otherMonth])
          expect(client.getQueryData(key)).toEqual([]);
        for (const key of [target, month]) {
          const events = client.getQueryData<Event[]>(key)!;
          expect(events).toHaveLength(initial.length + 1);
          expect(events.at(-1)?.athleteId).toBe(1);
          if (confirmed) expect(events.at(-1)?.eventId).toBe(12);
          else expect(events.at(-1)?.eventId).toBeLessThan(0);
        }
      };
      try {
        await act(async () =>
          root.render(
            <QueryClientProvider client={client}>
              <Probe />
            </QueryClientProvider>,
          ),
        );
        let result: Promise<Event>;
        await act(async () => {
          result = submit();
        });
        check(false);
        await act(async () => {
          resolve(event);
          await result;
        });
        check(true);
      } finally {
        await act(async () => root.unmount());
        client.clear();
      }
    },
  );
});
