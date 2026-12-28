// @vitest-environment jsdom
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WeatherSettingsCard } from './weather-settings-card';

const api = vi.hoisted(() => ({
  settings: vi.fn(),
  update: vi.fn(),
  search: vi.fn(),
  mutate: vi.fn(),
}));

vi.mock('@/api/athlete', () => ({
  useGetAthleteSettingsQuery: api.settings,
  useUpdateAthleteSettingsMutation: () => ({
    mutate: api.mutate,
    isPending: false,
  }),
}));
vi.mock('@/api/weather', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/weather')>()),
  useSearchWeatherPlacesQuery: api.search,
}));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy({}, { get: (_, key) => () => String(key) }),
}));
vi.mock('@/paraglide/runtime', () => ({ getLocale: () => 'de' }));
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const dresden = {
  label: 'Dresden, Sachsen, Deutschland',
  latitude: 51.05089,
  longitude: 13.73832,
};

describe('weather settings card', () => {
  let element: HTMLDivElement;
  let root: Root;

  const render = async (settings: unknown) => {
    api.settings.mockReturnValue({ data: settings, isLoading: false });
    await act(async () => {
      root.render(<WeatherSettingsCard athleteId={24220} />);
    });
  };
  const input = () =>
    element.querySelector<HTMLInputElement>('#weather-place')!;
  const toggle = () =>
    element.querySelector<HTMLButtonElement>('#weather-enabled')!;
  const button = (text: string) =>
    [...element.querySelectorAll('button')].find(
      (node) => node.textContent === text,
    );
  const suggestion = (name: string) =>
    [
      ...element.querySelectorAll<HTMLButtonElement>('[data-weather-place]'),
    ].find((node) => node.textContent?.startsWith(name));
  const type = async (value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )!.set!.call(input(), value);
      input().dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  /** Lets the debounce run out */
  const settle = async () => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    api.search.mockReturnValue({
      data: undefined,
      isFetching: false,
      isError: false,
    });
    element = document.createElement('div');
    root = createRoot(element);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.useRealTimers();
  });

  it('shows the saved place and offers to remove it', async () => {
    await render({
      weatherLocationName: dresden.label,
      weatherLocationEnabled: true,
    });
    expect(element.textContent).toContain(dresden.label);
    expect(button('weather_place_clear')).toBeTruthy();
    expect(toggle().disabled).toBe(false);

    await act(async () => button('weather_place_clear')!.click());
    expect(api.mutate).toHaveBeenCalledWith({ weatherLocationName: null });
  });

  it('saves a picked place with its coordinates', async () => {
    api.search.mockReturnValue({
      data: [dresden],
      isFetching: false,
      isError: false,
    });
    await render(null);
    expect(element.textContent).toContain('weather_place_none');
    // Nothing to show yet: the offer to clear only appears with a place
    expect(button('weather_place_clear')).toBeUndefined();

    await type('Dresden');
    await act(async () => button('weather_place_search')!.click());
    // The place names come back in the interface language
    expect(api.search).toHaveBeenLastCalledWith('Dresden', 'de');

    await act(async () => suggestion('Dresden')!.click());
    expect(api.mutate).toHaveBeenCalledWith({
      weatherLocationName: dresden.label,
      weatherLocationLatitude: dresden.latitude,
      weatherLocationLongitude: dresden.longitude,
      weatherLocationEnabled: true,
    });
    // The field is cleared: the picked place is shown as the description
    expect(input().value).toBe('');
  });

  it('waits for two characters and a pause before searching', async () => {
    await render(null);
    await type('H');
    await settle();
    // One character is no name the search asks for
    expect(api.search).toHaveBeenLastCalledWith('', 'de');

    await type('Hof');
    // Typing alone does not send anything yet
    expect(api.search).toHaveBeenLastCalledWith('', 'de');
    await settle();
    expect(api.search).toHaveBeenLastCalledWith('Hof', 'de');
  });

  it('says how long the name has to be while it is too short', async () => {
    await render(null);
    await type('H');
    expect(element.textContent).toContain('weather_place_min_chars');
    await type('Hof');
    expect(element.textContent).not.toContain('weather_place_min_chars');
  });

  it('says when no place matches the name', async () => {
    api.search.mockReturnValue({ data: [], isFetching: false, isError: false });
    await render(null);
    await type('Xyzzy');
    await settle();
    expect(element.textContent).toContain('weather_place_no_result');
  });

  it('says the search is not answering, not that the place is unknown', async () => {
    // The API answers 503 when the geocoder cannot be reached: the athlete
    // must not read that as "there is no such place"
    api.search.mockReturnValue({
      data: undefined,
      isFetching: false,
      isError: true,
    });
    await render(null);
    await type('Dresden');
    await settle();
    expect(element.textContent).toContain('weather_place_search_failed');
    expect(element.textContent).not.toContain('weather_place_no_result');
  });

  it('marks the place that is already chosen', async () => {
    api.search.mockReturnValue({
      data: [dresden],
      isFetching: false,
      isError: false,
    });
    await render({
      weatherLocationName: dresden.label,
      weatherLocationEnabled: true,
    });
    await type('Dresden');
    await settle();
    const row = suggestion('Dresden')!;
    expect(row.querySelector('svg.text-primary')).not.toBeNull();
  });

  it('switches the calendar weather off without losing the place', async () => {
    await render({
      weatherLocationName: dresden.label,
      weatherLocationEnabled: true,
    });
    await act(async () => toggle().click());
    expect(api.mutate).toHaveBeenCalledWith({ weatherLocationEnabled: false });
  });

  it('has nothing to switch off before a place is chosen', async () => {
    await render(null);
    expect(toggle().disabled).toBe(true);
  });
});
