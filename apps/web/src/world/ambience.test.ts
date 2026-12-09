import { afterEach, describe, expect, it, vi } from 'vitest';

import { Ambience, freewheelRate } from './ambience';
import { updateSettings } from './settings';
import { playBadge, playLevelUp, playShift } from './sounds';

/**
 * Just enough of Web Audio to run the graph: every node connects, every
 * parameter takes its automation, and each source's start is noted
 */
function fakeAudio() {
  const starts: unknown[][] = [];
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
    setTargetAtTime() {},
  });
  const node = (): Record<string, unknown> =>
    new Proxy({} as Record<string, unknown>, {
      get(target, key: string) {
        if (key === 'connect') return (next: unknown) => next;
        if (key === 'start') return (...args: unknown[]) => starts.push(args);
        if (key === 'stop') return () => {};
        if (!(key in target)) target[key] = param();
        return target[key];
      },
    });
  class FakeContext {
    currentTime = 0;
    sampleRate = 8000;
    state = 'running';
    destination = node();
    createBuffer(_channels: number, length: number) {
      return { getChannelData: () => new Float32Array(length) };
    }
    createGain = node;
    createBiquadFilter = node;
    createStereoPanner = node;
    createOscillator = node;
    createBufferSource = node;
    createConvolver = node;
    createDynamicsCompressor = node;
    resume() {}
    close() {}
  }
  return { FakeContext, starts };
}

describe('the ride ambience', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    updateSettings({ sounds: false, volume: 0.8 });
  });

  it('ticks the freewheel faster with the speed, to a buzz', () => {
    expect(freewheelRate(0)).toBe(1);
    // 30 km/h on a road wheel: about 94 clicks a second
    expect(freewheelRate(30 / 3.6)).toBeCloseTo(93.9, 0);
    expect(freewheelRate(4)).toBeLessThan(freewheelRate(8));
  });

  it('clicks the freewheel only when the legs stop', () => {
    const { FakeContext, starts } = fakeAudio();
    vi.stubGlobal('AudioContext', FakeContext);
    updateSettings({ sounds: true });
    const ambience = new Ambience();
    const around = { crowd: 0, village: 0, woods: 0 };
    const ticks = () => starts.filter((args) => args[2] === 0.015).length;
    ambience.update(0.016, 8, around, 1, 90);
    expect(ticks()).toBe(0);
    ambience.update(0.016, 8, around, 1, 0);
    // An eighth of a second ahead, at about 90 a second
    expect(ticks()).toBeGreaterThan(5);
    expect(ticks()).toBeLessThan(15);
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

  it('plays the moments only with the sounds on and some volume', () => {
    const made = vi.fn();
    vi.stubGlobal('AudioContext', made);
    updateSettings({ sounds: false });
    playShift(true);
    updateSettings({ sounds: true, volume: 0 });
    playLevelUp();
    expect(made).not.toHaveBeenCalled();
  });

  it('builds each moment without a fault', () => {
    const { FakeContext, starts } = fakeAudio();
    vi.stubGlobal('AudioContext', FakeContext);
    updateSettings({ sounds: true, volume: 0.8 });
    expect(() => {
      playShift(false);
      playBadge();
      playLevelUp();
    }).not.toThrow();
    expect(starts.length).toBeGreaterThan(20);
  });
});
