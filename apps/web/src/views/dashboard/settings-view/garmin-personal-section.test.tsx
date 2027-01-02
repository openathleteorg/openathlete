// @vitest-environment jsdom
import { getLocale } from '@/paraglide/runtime';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GarminPersonalStatus } from '@openathlete/shared';

import { GarminPersonalSection } from './garmin-personal-section';

const state = vi.hoisted(() => ({ userId: 1 }));
const api = vi.hoisted(() => ({
  status: vi.fn(),
  connect: vi.fn(),
  preferences: vi.fn(),
  disconnect: vi.fn(),
  sync: vi.fn(),
  incidents: vi.fn(),
  retryIncident: vi.fn(),
  metricsStatus: vi.fn(),
  syncMetrics: vi.fn(),
}));
vi.mock('@/api/garmin-personal/garmin-personal.api', () => ({
  GarminPersonalAPI: api,
}));
vi.mock('@/api/user', () => ({
  useGetMeQuery: () => ({ data: { userId: state.userId } }),
}));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const disconnected: GarminPersonalStatus = {
  connected: false,
  preferences: { activities: false, automatic: false },
  status: 'disconnected',
  error: null,
  result: null,
  lastSyncedAt: null,
};

describe('Garmin Personal settings', () => {
  let element: HTMLDivElement;
  let root: Root;
  let cache: QueryClient;
  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={cache}>
          <GarminPersonalSection />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
  const key = () =>
    element.querySelector<HTMLInputElement>('#garmin-personal-key')!;
  const fill = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const button = (text: string) =>
    [...element.querySelectorAll('button')].find(
      (v) => v.textContent === text,
    )!;
  beforeEach(() => {
    vi.resetAllMocks();
    state.userId = 1;
    api.status.mockResolvedValue(disconnected);
    api.incidents.mockResolvedValue({ incidents: [], total: 0, pageSize: 25 });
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

  it('requires separate activity consent and clears a rejected key', async () => {
    api.connect.mockRejectedValue(new Error('synthetic rejection'));
    await render();
    expect(
      element
        .querySelector('#garmin-personal-activities')
        ?.getAttribute('data-state'),
    ).toBe('unchecked');
    await fill(key(), 'synthetic-personal-key');
    await act(async () =>
      element
        .querySelector('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        ),
    );
    await render();
    expect(api.connect).toHaveBeenCalledWith(
      {
        apiKey: 'synthetic-personal-key',
        activities: false,
        metrics: false,
        automatic: false,
      },
      expect.anything(),
    );
    expect(key().value).toBe('');
  });
  it('identifies a rejected key without suggesting an import failure', async () => {
    api.connect.mockRejectedValue({
      isAxiosError: true,
      response: { data: { message: 'key_required' } },
    });
    await render();
    await fill(key(), 'synthetic-personal-key');
    await act(async () =>
      element
        .querySelector('form')!
        .dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true }),
        ),
    );
    await render();
    expect(toast.error).toHaveBeenCalledWith('garmin_personal_key_required');
    expect(key().value).toBe('');
  });
  it('clears a draft key when switching users', async () => {
    await render();
    await fill(key(), 'synthetic-personal-key');
    expect(key().value).toBe('synthetic-personal-key');
    state.userId = 2;
    await render();
    expect(key().value).toBe('');
    expect(cache.getQueryData(['garmin-personal', 2])).toEqual(disconnected);
  });
  it('shows persisted incidents, search dates and resolved status with paginated owner-specific requests', async () => {
    api.status.mockResolvedValue({
      ...disconnected,
      connected: true,
      status: 'partial',
      preferences: { activities: true, automatic: false },
    });
    const item = {
      id: 1,
      externalId: '123',
      name: 'Synthetic ride',
      windowStart: '2020-01-01',
      windowEnd: '2020-01-28',
      stage: 'parse',
      reason: 'fit_invalid',
      retryable: true,
      occurrences: 2,
      firstSeenAt: '2026-12-22T00:00:00Z',
      lastSeenAt: '2026-12-22T01:00:00Z',
      resolvedAt: null,
    };
    api.incidents.mockImplementation(async (page: number) => ({
      incidents:
        page === 1
          ? [item, { ...item, id: 3, externalId: '789', quarantined: true }]
          : [
              {
                ...item,
                id: 2,
                externalId: '456',
                name: 'Resolved ride',
                resolvedAt: '2026-12-22T02:00:00Z',
              },
            ],
      total: 26,
      pageSize: 25,
    }));
    await render();
    await render();
    expect(api.incidents).toHaveBeenCalledWith(1);
    expect(element.textContent).toContain('Synthetic ride');
    expect(element.textContent).toContain('garmin_incident_quarantined');
    expect(element.textContent).toContain('garmin_incident_fit_invalid');
    expect(element.textContent).toContain('garmin_incident_unresolved');
    api.retryIncident.mockResolvedValue({ queued: false });
    await act(async () => button('garmin_incident_retry').click());
    await render();
    expect(api.retryIncident).toHaveBeenCalledTimes(1);
    expect(api.retryIncident.mock.calls[0][0]).toBe(1);
    expect(api.sync).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('garmin_incident_retry_busy');
    await act(async () => button('year_review_next').click());
    await render();
    expect(api.incidents).toHaveBeenCalledWith(2);
    expect(element.textContent).toContain('Resolved ride');
    expect(element.textContent).toContain('garmin_incident_resolved');
    expect(button('garmin_incident_retry')).toBeUndefined();
  });

  it('shows queued work without claiming completion or starting it again', async () => {
    api.status.mockResolvedValue({
      ...disconnected,
      connected: true,
      preferences: { activities: true, automatic: false },
      status: 'queued',
    });
    await render();
    expect(element.querySelector('[role=status]')?.textContent).toBe(
      'garmin_personal_queued',
    );
    expect(button('garmin_personal_sync').disabled).toBe(true);
    expect(button('garmin_personal_disconnect').disabled).toBe(false);
    expect(api.sync).not.toHaveBeenCalled();
  });
  it.each(['queued', 'running'] as const)(
    'locks preferences during %s work and unlocks them when finished',
    async (status) => {
      const data = {
        ...disconnected,
        connected: true,
        preferences: { activities: true, automatic: false },
        status,
      };
      api.status.mockResolvedValue(data);
      await render();
      for (const id of ['activities', 'automatic']) {
        const checkbox = element.querySelector<HTMLButtonElement>(
          '#garmin-personal-' + id,
        )!;
        expect(checkbox.disabled).toBe(true);
        await act(async () => checkbox.click());
      }
      expect(api.preferences).not.toHaveBeenCalled();
      expect(element.textContent).toContain(
        'garmin_personal_preferences_locked',
      );
      await act(async () =>
        cache.setQueryData(['garmin-personal', 1], {
          ...data,
          status: 'completed',
        }),
      );
      await render();
      expect(
        element.querySelector<HTMLButtonElement>('#garmin-personal-activities')!
          .disabled,
      ).toBe(false);
      expect(
        element.querySelector<HTMLButtonElement>('#garmin-personal-automatic')!
          .disabled,
      ).toBe(false);
    },
  );
  it('shows unsupported files as skipped separately from failures and matches', async () => {
    api.status.mockResolvedValue({
      ...disconnected,
      connected: true,
      status: 'completed',
      result: {
        imported: 0,
        matched: 0,
        skipped: 1,
        failed: 0,
        needsReview: 0,
        pending: 0,
        truncated: false,
      },
    });
    await render();
    expect(element.textContent).toContain('garmin_personal_skipped');
    expect(element.querySelector('[role=alert]')).toBeNull();
  });
  it('separates an import failure from the accepted key', async () => {
    api.status.mockResolvedValue({
      ...disconnected,
      connected: true,
      preferences: { activities: true, automatic: false },
      status: 'failed',
      error: 'unavailable',
    });
    await render();
    expect(element.textContent).toContain('garmin_personal_key_accepted');
    expect(element.querySelector('[role=alert]')?.textContent).toBe(
      'garmin_personal_import_failed',
    );
    expect(element.textContent).not.toContain('garmin_personal_key_required');
    expect(element.textContent).not.toContain('garmin_personal_request_failed');
  });
  it('does not claim the key is accepted after Garmin rejects it', async () => {
    api.status.mockResolvedValue({
      ...disconnected,
      connected: true,
      preferences: { activities: true, automatic: false },
      status: 'key_required',
      error: 'key_required',
    });
    await render();
    expect(element.textContent).not.toContain('garmin_personal_key_accepted');
    expect(element.querySelector('[role=alert]')?.textContent).toBe(
      'garmin_personal_key_required',
    );
  });
  it.each([
    [true, true],
    [false, true],
    [true, false],
  ])(
    'requests wellness independently (activities=%s, wellness queued=%s)',
    async (activities, queued) => {
      api.status.mockResolvedValue({
        ...disconnected,
        connected: true,
        status: 'idle',
        preferences: { activities, metrics: true, automatic: false },
      });
      api.metricsStatus.mockResolvedValue({
        status: 'idle',
        startDate: null,
        endDate: null,
        days: 0,
        completed: 0,
        failed: 0,
        error: null,
        result: {
          imported: 0,
          updated: 0,
          preserved: 0,
          missing: 0,
          warnings: [],
        },
        tasks: [],
      });
      // A failed activity request must still allow the independent wellness import.
      api.sync.mockRejectedValue(new Error('Activity queue unavailable'));
      api.syncMetrics.mockResolvedValue({ queued });
      await render();
      await fill(
        element.querySelector<HTMLInputElement>('#garmin-personal-start')!,
        '2020-01-01',
      );
      await fill(
        element.querySelector<HTMLInputElement>('#garmin-personal-end')!,
        '2020-01-02',
      );
      await act(async () => button('garmin_personal_sync').click());
      await render();
      expect(api.syncMetrics).toHaveBeenCalledWith(
        { startDate: '2020-01-01', endDate: '2020-01-02' },
        expect.anything(),
      );
      if (!queued)
        expect(toast.error).toHaveBeenCalledWith(
          'garmin_personal_metrics_already_running',
        );
      if (activities)
        expect(api.sync).toHaveBeenCalledWith(
          { startDate: '2020-01-01', endDate: '2020-01-02' },
          expect.anything(),
        );
      else expect(api.sync).not.toHaveBeenCalled();
    },
  );
  it('reports when the requested activity range was not queued because another import is active', async () => {
    api.status.mockResolvedValue({
      ...disconnected,
      connected: true,
      status: 'idle',
      preferences: { activities: true, automatic: false },
    });
    api.sync.mockResolvedValue({ queued: false });
    await render();
    await act(async () => button('garmin_personal_sync').click());
    await render();
    expect(toast.error).toHaveBeenCalledWith(
      'garmin_personal_activity_already_running',
    );
    expect(api.sync).toHaveBeenCalledTimes(1);
  });

  it('sends wellness only the last 28 days of a longer history import', async () => {
    api.status.mockResolvedValue({
      ...disconnected,
      connected: true,
      status: 'idle',
      preferences: { activities: true, metrics: true, automatic: false },
    });
    api.metricsStatus.mockResolvedValue({
      status: 'idle',
      startDate: null,
      endDate: null,
      days: 0,
      completed: 0,
      failed: 0,
      error: null,
      result: {
        imported: 0,
        updated: 0,
        preserved: 0,
        missing: 0,
        warnings: [],
      },
      tasks: [],
    });
    api.sync.mockResolvedValue({ queued: true });
    api.syncMetrics.mockResolvedValue({ queued: true });
    await render();
    await fill(
      element.querySelector<HTMLInputElement>('#garmin-personal-start')!,
      '2020-01-01',
    );
    await fill(
      element.querySelector<HTMLInputElement>('#garmin-personal-end')!,
      '2020-03-01',
    );
    await act(async () => button('garmin_personal_sync').click());
    await render();
    expect(api.sync).toHaveBeenCalledWith(
      { startDate: '2020-01-01', endDate: '2020-03-01' },
      expect.anything(),
    );
    expect(api.syncMetrics).toHaveBeenCalledWith(
      { startDate: '2020-02-03', endDate: '2020-03-01' },
      expect.anything(),
    );
  });
  it('shows daily wellness tasks and locks controls while they are running', async () => {
    api.status.mockResolvedValue({
      ...disconnected,
      connected: true,
      status: 'idle',
      preferences: { activities: false, metrics: true, automatic: false },
    });
    api.metricsStatus.mockResolvedValue({
      status: 'running',
      startDate: '2020-01-01',
      endDate: '2020-01-02',
      days: 2,
      completed: 1,
      failed: 0,
      error: null,
      result: {
        imported: 6,
        updated: 0,
        preserved: 0,
        missing: 0,
        warnings: [],
      },
      tasks: [
        { date: '2020-01-01', status: 'completed', error: null },
        { date: '2020-01-02', status: 'running', error: null },
      ],
    });
    await render();
    await vi.waitFor(async () => {
      await render();
      expect(element.querySelector('details')).not.toBeNull();
    });
    expect(element.querySelector('details')?.textContent).toContain(
      new Intl.DateTimeFormat(getLocale(), {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(new Date('2020-01-01T00:00:00Z')),
    );
    expect(element.querySelector('details')?.textContent).toContain(
      new Intl.DateTimeFormat(getLocale(), {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }).format(new Date('2020-01-02T00:00:00Z')),
    );
    for (const id of ['activities', 'metrics', 'automatic'])
      expect(
        element.querySelector<HTMLButtonElement>('#garmin-personal-' + id)!
          .disabled,
      ).toBe(true);
    expect(button('garmin_personal_disconnect').disabled).toBe(false);
  });
});
