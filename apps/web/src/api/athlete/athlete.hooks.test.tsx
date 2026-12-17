// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useUpdateAthleteSettingsMutation } from './athlete.hooks';

const api = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock('./athlete.api', () => ({
  AthleteAPI: {
    updateAthleteSettings: api.update,
    getAthleteSettings: vi.fn(),
    getMyAthlete: vi.fn(),
    getCoachedAthletes: vi.fn(),
    getGarminData: vi.fn(),
    getMyCoaches: vi.fn(),
    inviteCoach: vi.fn(),
    inviteAthlete: vi.fn(),
    inviteAthletes: vi.fn(),
    removeAthlete: vi.fn(),
    removeCoach: vi.fn(),
    getPendingInvitations: vi.fn(),
    getSentAthleteInvitations: vi.fn(),
    getSentCoachInvitations: vi.fn(),
    acceptInvitation: vi.fn(),
    rejectInvitation: vi.fn(),
    cancelAthleteInvitation: vi.fn(),
    resendAthleteInvitation: vi.fn(),
    cancelCoachInvitation: vi.fn(),
  },
}));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const ATHLETE = 24220;

let root: Root;
let element: HTMLDivElement;
let cache: QueryClient;
let mutate: (body: Record<string, unknown>) => void;

/** Mounts the mutation hook and waits a tick */
const render = async () => {
  function Harness() {
    const mutation = useUpdateAthleteSettingsMutation(ATHLETE);
    mutate = (body) => mutation.mutate(body);
    return null;
  }
  await act(async () => {
    root.render(
      <QueryClientProvider client={cache}>
        <Harness />
      </QueryClientProvider>,
    );
  });
};

/** The mutation settles out of band: a macrotask lets its onSuccess run */
const save = async (body: Record<string, unknown>) => {
  await act(async () => {
    mutate(body);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

const invalidated = () => {
  const spy = vi.spyOn(cache, 'invalidateQueries');
  return {
    keys: () => spy.mock.calls.map(([filters]) => filters?.queryKey),
  };
};

beforeEach(() => {
  vi.resetAllMocks();
  api.update.mockResolvedValue({});
  cache = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  element = document.createElement('div');
  root = createRoot(element);
});
afterEach(() => {
  act(() => root.unmount());
  cache.clear();
});

/**
 * The forecast is cached for an hour (staleTime), so nothing but an
 * invalidation makes the calendar follow a changed place or switch: without
 * it the line stayed as it was until a hard reload.
 */
it('invalidates the forecast when the switch changes', async () => {
  await render();
  const { keys } = invalidated();
  await save({ weatherLocationEnabled: false });
  expect(keys()).toContainEqual(['WeatherAPI.getAthleteWeather']);
});

it('invalidates the forecast when the place changes', async () => {
  await render();
  const { keys } = invalidated();
  await save({ weatherLocationName: 'Dresden, Sachsen, Deutschland' });
  expect(keys()).toContainEqual(['WeatherAPI.getAthleteWeather']);
});

it('leaves the calendar alone for the other settings', async () => {
  await render();
  const { keys } = invalidated();
  await save({ requireRpe: true });
  expect(keys()).not.toContainEqual(['WeatherAPI.getAthleteWeather']);
});
