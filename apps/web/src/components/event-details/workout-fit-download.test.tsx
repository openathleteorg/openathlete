// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { Event } from '@openathlete/shared';

import { WorkoutFitDownload } from './workout-fit-download';

const state = vi.hoisted(() => ({
  native: false,
  download: vi.fn(),
  share: vi.fn(),
  error: vi.fn(),
}));
vi.mock('@/contexts/auth', () => ({
  useAuthContext: () => ({
    user: { roles: ['COACH'], timeZone: 'Europe/Paris' },
  }),
}));
vi.mock('@/api/athlete', () => ({
  useGetMyAthleteQuery: () => ({ data: undefined }),
  useGetMyCoachedAthletesQuery: () => ({
    data: [{ athleteId: 9, user: { timeZone: 'America/Bogota' } }],
  }),
}));
vi.mock('@/api/training-zone', () => ({
  useGetTrainingZones: () => ({ data: [] }),
}));
vi.mock('@/api/metric', () => ({
  useGetLatestMetricsQuery: () => ({ data: {} }),
}));
vi.mock('@/utils/capacitor', () => ({ isCapacitor: () => state.native }));
vi.mock('@/utils/csv', () => ({ downloadFile: state.download }));
vi.mock('@/utils/share-file', () => ({ shareFile: state.share }));
vi.mock('sonner', () => ({ toast: { error: state.error } }));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const event = {
  type: 'TRAINING',
  eventId: 8,
  athleteId: 9,
  sport: 'RUNNING',
  name: 'Easy run',
  startDate: new Date('2027-01-01T02:00:00Z'),
  workout: {
    steps: [
      {
        stepType: 'STEADY',
        durationType: 'TIME',
        durationValue: 120,
        targets: [],
      },
    ],
  },
} as unknown as Event;

let container: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.clearAllMocks();
  state.native = false;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
async function click(input = event) {
  act(() => root.render(<WorkoutFitDownload event={input} />));
  const button = container.querySelector<HTMLButtonElement>(
    '[data-workout-fit-download]',
  )!;
  await act(async () => {
    button.click();
    await vi.waitFor(() =>
      expect(
        state.download.mock.calls.length +
          state.share.mock.calls.length +
          state.error.mock.calls.length,
      ).toBe(1),
    );
  });
}
it.each([false, true])(
  'delivers the binary workout through the platform file handler (native: %s)',
  async (native) => {
    state.native = native;
    await click();
    const name = '2026-12-31-Easy-run.fit';
    const file = native
      ? state.share.mock.calls[0][0]
      : state.download.mock.calls[0][1];
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe(name);
    expect(file.size).toBeGreaterThan(14);
    if (native) {
      expect(state.share).toHaveBeenCalledWith(file, { title: name });
      expect(state.download).not.toHaveBeenCalled();
    } else {
      expect(state.download).toHaveBeenCalledWith(name, file);
      expect(state.share).not.toHaveBeenCalled();
    }
  },
);
it('keeps unsupported instructions out of both file handlers and explains why', async () => {
  await click({
    ...event,
    workout: {
      steps: [
        {
          stepType: 'REPEAT',
          targets: [],
          repeatBlock: { kind: 'AMRAP', repetitions: 2, childSteps: [] },
        },
      ],
    },
  } as unknown as Event);
  expect(state.error).toHaveBeenCalledWith('workout_fit_unsupported');
  expect(state.download).not.toHaveBeenCalled();
  expect(state.share).not.toHaveBeenCalled();
});
