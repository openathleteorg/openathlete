// @vitest-environment jsdom
import { MAP_APPEARANCE } from '@/utils/local-storage';
import { act } from 'react';
import { type Root, createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_APPEARANCE,
  MapAppearance,
  availableBaseMaps,
  heatRamp,
  setMapAppearance,
  useMapAppearance,
} from './map-appearance';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let seen: MapAppearance | undefined;

function Probe() {
  seen = useMapAppearance();
  return null;
}

async function mount() {
  root = createRoot(document.createElement('div'));
  await act(async () => root!.render(<Probe />));
}

describe('useMapAppearance', () => {
  afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    localStorage.clear();
    vi.unstubAllEnvs();
  });

  it('starts orange on the dark grey map', async () => {
    await mount();
    expect(seen).toEqual(DEFAULT_APPEARANCE);
    expect(DEFAULT_APPEARANCE).toEqual({ palette: 'orange', base: 'dark' });
  });

  it('offers the satellite map only in a build that allows its host', async () => {
    expect(availableBaseMaps()).toEqual(['dark', 'light']);
    // Chosen in an earlier build: not asked for any more
    localStorage.setItem(
      MAP_APPEARANCE,
      JSON.stringify({ palette: 'blue', base: 'satellite' }),
    );
    await mount();
    expect(seen).toEqual({ palette: 'blue', base: 'dark' });

    vi.stubEnv('VITE_SATELLITE_MAP', 'true');
    expect(availableBaseMaps()).toEqual(['dark', 'light', 'satellite']);
  });

  it('keeps a choice on the device, one part at a time', async () => {
    vi.stubEnv('VITE_SATELLITE_MAP', 'true');
    await mount();
    act(() => setMapAppearance({ palette: 'blue' }));
    act(() => setMapAppearance({ base: 'satellite' }));
    expect(seen).toEqual({ palette: 'blue', base: 'satellite' });
    expect(JSON.parse(localStorage.getItem(MAP_APPEARANCE)!)).toEqual({
      palette: 'blue',
      base: 'satellite',
    });
  });

  it('falls back on what it does not know', async () => {
    localStorage.setItem(
      MAP_APPEARANCE,
      JSON.stringify({ palette: 'pink', base: 'dark' }),
    );
    await mount();
    expect(seen).toEqual({ palette: 'orange', base: 'dark' });
    localStorage.setItem(MAP_APPEARANCE, '{broken');
    act(() => setMapAppearance({}));
    expect(seen).toEqual(DEFAULT_APPEARANCE);
  });
});

describe('heatRamp', () => {
  it('goes deeper rather than whiter on the light map', () => {
    const ramp = heatRamp('blue', 'light');
    const sum = (level: number) =>
      ramp[level * 4] + ramp[level * 4 + 1] + ramp[level * 4 + 2];
    expect(sum(255)).toBeLessThan(sum(40));
  });

  it('runs from the darkest stop to nearly white, opaque', () => {
    const ramp = heatRamp('orange', 'dark');
    const at = (level: number) => [...ramp.slice(level * 4, level * 4 + 4)];
    expect(at(255)).toEqual([255, 247, 235, 255]);
    const brightness = (level: number) =>
      at(level)[0] + at(level)[1] + at(level)[2];
    expect(brightness(40)).toBeLessThan(brightness(150));
    expect(brightness(150)).toBeLessThan(brightness(255));
  });
});
