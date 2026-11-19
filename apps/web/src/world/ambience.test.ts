import { afterEach, describe, expect, it, vi } from 'vitest';

import { Ambience } from './ambience';
import { updateSettings } from './settings';

describe('the ride ambience', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    updateSettings({ sounds: false });
  });

  it('makes no sound, nor any audio context, while sounds are off', () => {
    const made = vi.fn();
    vi.stubGlobal('AudioContext', made);
    updateSettings({ sounds: false });
    const ambience = new Ambience();
    ambience.update(0.016, 10, { crowd: 1, village: 0, woods: 0 });
    expect(made).not.toHaveBeenCalled();
  });

  it('never fails the ride where audio is missing', () => {
    vi.stubGlobal('AudioContext', undefined);
    updateSettings({ sounds: true });
    const ambience = new Ambience();
    expect(() =>
      ambience.update(0.016, 10, { crowd: 0.5, village: 0.2, woods: 0.3 }),
    ).not.toThrow();
  });
});
