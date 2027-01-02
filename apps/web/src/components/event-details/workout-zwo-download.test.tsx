// @vitest-environment jsdom
import { type ReactNode, act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Event } from '@openathlete/shared';

import { WorkoutZwoDownload } from './workout-zwo-download';

const state = vi.hoisted(() => ({
  native: false,
  user: { roles: ['ATHLETE'], timeZone: 'UTC' },
  own: { athleteId: 9 },
  coached: [{ athleteId: 9, user: { timeZone: 'America/Bogota' } }],
  coachedPending: false,
  metrics: undefined as unknown,
  pending: false,
  query: vi.fn(),
  download: vi.fn(),
  shareFile: vi.fn(),
  toastError: vi.fn(),
  zones: [] as unknown[],
  zoneQuery: vi.fn(),
  zonesPending: false,
}));
vi.mock('@/contexts/auth', () => ({
  useAuthContext: () => ({ user: state.user }),
}));
vi.mock('@/api/athlete', () => ({
  useGetMyAthleteQuery: () => ({ data: state.own, isLoading: false }),
  useGetMyCoachedAthletesQuery: () => ({
    data: state.coached,
    isLoading: state.coachedPending,
  }),
}));
vi.mock('@/api/training-zone', () => ({
  useGetTrainingZones: (...args: unknown[]) => {
    state.zoneQuery(...args);
    return { data: state.zones, isPending: state.zonesPending };
  },
}));
vi.mock('@/api/metric', () => ({
  useGetLatestMetricsQuery: (...args: unknown[]) => {
    state.query(...args);
    return { data: state.metrics, isPending: state.pending };
  },
}));
vi.mock('@/utils/capacitor', () => ({ isCapacitor: () => state.native }));
vi.mock('@/utils/csv', () => ({ downloadFile: state.download }));
vi.mock('@/utils/share-file', () => ({ shareFile: state.shareFile }));
vi.mock('sonner', () => ({ toast: { error: state.toastError } }));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
vi.mock('../ui/dialog', () => ({
  Dialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div>{children}</div> : null,
  DialogContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: ReactNode }) => (
    <p>{children}</p>
  ),
}));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
const event = {
  eventId: 5,
  athleteId: 9,
  type: 'TRAINING',
  sport: 'VIRTUAL_RIDE',
  name: 'Recovery',
  startDate: new Date('2026-12-06T12:00:00Z'),
  workout: {
    steps: [
      {
        orderIndex: 0,
        stepType: 'STEADY',
        durationType: 'TIME',
        durationValue: 120,
        notes: 'Respira suave',
        targets: [
          { targetType: 'POWER', metricType: 'FTP_CYCLING', targetValue: 0.5 },
        ],
      },
    ],
  },
} as unknown as Event;
describe('ZWO session download', () => {
  let container: HTMLDivElement, root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    state.native = false;
    state.user = { roles: ['ATHLETE'], timeZone: 'UTC' };
    state.own = { athleteId: 9 };
    state.coachedPending = false;
    state.metrics = undefined;
    state.pending = false;
    state.zones = [];
    state.zonesPending = false;
    vi.clearAllMocks();
    state.shareFile.mockResolvedValue('shared');
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  const render = (e = event) =>
    act(() => root.render(<WorkoutZwoDownload event={e} />));
  const click = (selector: string) =>
    act(() => container.querySelector<HTMLButtonElement>(selector)!.click());
  it('downloads a Blob from the saved session after showing export options', () => {
    render();
    click('[data-workout-zwo-open]');
    expect(container.textContent).toContain('workout_zwo_ranges');
    click('[data-workout-zwo-download]');
    expect(state.download).toHaveBeenCalledWith(
      '2026-12-06-Recovery.zwo',
      expect.any(Blob),
    );
    expect(state.query).toHaveBeenLastCalledWith(9, { enabled: true });
  });
  it.each([false, true])(
    'uses the coached athlete’s day across New Year (native: %s)',
    (native) => {
      state.native = native;
      state.user = { roles: ['COACH', 'ATHLETE'], timeZone: 'Europe/Paris' };
      state.own = { athleteId: 10 };
      state.coachedPending = true;
      const session = { ...event, startDate: new Date('2027-01-01T02:00:00Z') };
      render(session);
      click('[data-workout-zwo-open]');
      expect(
        container.querySelector<HTMLButtonElement>(
          '[data-workout-zwo-download]',
        )!.disabled,
      ).toBe(true);
      state.coachedPending = false;
      render(session);
      click('[data-workout-zwo-download]');
      const name = '2026-12-31-Recovery.zwo';
      if (native) expect(state.shareFile.mock.calls[0][0].name).toBe(name);
      else expect(state.download).toHaveBeenCalledWith(name, expect.any(Blob));
    },
  );
  it('uses the account time zone when a coach exports their own workout', () => {
    state.user = { roles: ['ATHLETE', 'COACH'], timeZone: 'Europe/Paris' };
    render({ ...event, startDate: new Date('2026-12-31T23:30:00Z') });
    click('[data-workout-zwo-open]');
    click('[data-workout-zwo-download]');
    expect(state.download).toHaveBeenCalledWith(
      '2027-01-01-Recovery.zwo',
      expect.any(Blob),
    );
  });
  it.each(['blocks', 'duration'] as const)(
    'disables export and explains an excessive %s limit without fetching FTP',
    (limit) => {
      const e = structuredClone(event);
      if (e.type !== 'TRAINING') throw new Error('Expected a training fixture');
      const base = e.workout!.steps[0];
      e.workout!.steps =
        limit === 'blocks'
          ? Array.from({ length: 251 }, (_, orderIndex) => ({
              ...base,
              orderIndex,
              durationValue: 1,
            }))
          : [{ ...base, durationValue: 21601 }];
      render(e);
      const button = container.querySelector<HTMLButtonElement>(
        '[data-workout-zwo-open]',
      )!;
      expect(button.disabled).toBe(true);
      const reason = container.querySelector('[role="note"]')!;
      expect(reason.textContent).toBe('workout_zwo_limit');
      expect(button.getAttribute('aria-describedby')).toBe(reason.id);
      expect(state.query).toHaveBeenLastCalledWith(9, { enabled: false });
      expect(state.download).not.toHaveBeenCalled();
    },
  );
  it('does not silently export unsupported targets', () => {
    const e = structuredClone(event) as unknown as {
      workout: { steps: { targets: unknown[] }[] };
    };
    e.workout.steps[0].targets = [
      { targetType: 'HEARTRATE', targetValue: 120 },
    ];
    render(e as unknown as Event);
    click('[data-workout-zwo-open]');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'workout_zwo_unsupported',
    );
    expect(
      container.querySelector<HTMLButtonElement>('[data-workout-zwo-download]')
        ?.disabled,
    ).toBe(true);
  });
  it('uses the viewed athlete FTP and reports a missing FTP for watt targets', () => {
    const e = structuredClone(event) as unknown as {
      workout: { steps: { targets: unknown[] }[] };
    };
    e.workout.steps[0].targets = [{ targetType: 'POWER', targetValue: 100 }];
    render(e as unknown as Event);
    click('[data-workout-zwo-open]');
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'workout_zwo_ftp_missing',
    );
    state.metrics = { FTP_CYCLING: { value: 200 } };
    render(e as unknown as Event);
    expect(
      container.querySelector<HTMLButtonElement>('[data-workout-zwo-download]')
        ?.disabled,
    ).toBe(false);
    expect(state.query).toHaveBeenLastCalledWith(9, { enabled: true });
  });
  it('waits for the athlete zones and then enables a power-zone workout', () => {
    const e = structuredClone(event);
    if (e.type !== 'TRAINING') throw new Error('Expected a training fixture');
    e.workout!.steps[0].targets[0] = {
      ...e.workout!.steps[0].targets[0],
      targetType: 'ZONE',
      metricType: null,
      targetValue: 36,
    };
    state.zonesPending = true;
    state.metrics = { FTP_CYCLING: { value: 200 } };
    render(e);
    click('[data-workout-zwo-open]');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(
      container.querySelector<HTMLButtonElement>('[data-workout-zwo-download]')
        ?.disabled,
    ).toBe(true);
    state.zonesPending = false;
    state.zones = [
      {
        trainingZoneId: 36,
        type: 'POWER',
        index: 0,
        name: 'Recovery',
        values: [{ min: 0, max: 100, sports: ['VIRTUAL_RIDE'] }],
      },
    ];
    render(e);
    expect(
      container.querySelector<HTMLButtonElement>('[data-workout-zwo-download]')
        ?.disabled,
    ).toBe(false);
    expect(state.zoneQuery).toHaveBeenLastCalledWith(9, { enabled: true });
  });
  it('shares the same ZWO file in native apps and handles cancellation and retry', async () => {
    state.native = true;
    render();
    click('[data-workout-zwo-open]');
    const button = container.querySelector<HTMLButtonElement>(
      '[data-workout-zwo-download]',
    )!;
    expect(button.textContent).toContain('share_file_format');
    state.shareFile.mockResolvedValueOnce('cancelled');
    await act(async () => button.click());
    expect(state.shareFile).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '2026-12-06-Recovery.zwo',
        type: 'application/xml;charset=utf-8',
        size: expect.any(Number),
      }),
      { title: '2026-12-06-Recovery.zwo' },
    );
    expect(state.query).toHaveBeenLastCalledWith(9, { enabled: true });
    expect(state.download).not.toHaveBeenCalled();
    expect(state.toastError).not.toHaveBeenCalled();
    state.shareFile.mockRejectedValueOnce(new Error('Share failed'));
    await act(async () => button.click());
    expect(state.toastError).toHaveBeenCalledWith('file_export_failed');
    expect(button.disabled).toBe(false);
    await act(async () => button.click());
    expect(state.shareFile).toHaveBeenCalledTimes(3);
  });

  it.each([false, true])(
    'does not offer downloads for non-cycling views (native: %s)',
    (native) => {
      state.native = native;
      render({ ...event, sport: 'YOGA' } as Event);
      expect(container.querySelector('button')).toBeNull();
      expect(state.query).toHaveBeenLastCalledWith(9, { enabled: false });
    },
  );
});
