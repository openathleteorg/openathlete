import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FACES, FRAMES, type RiderLook } from './look';
import { prewarmModels } from './prewarm';

const built: string[] = [];
vi.mock('./bike', () => ({
  buildBike: (spec: { frame: string }, detail: string) => {
    built.push(`bike:${spec.frame}:${detail}`);
    return { dispose: () => undefined };
  },
}));
vi.mock('./rider', () => ({
  buildRider: (spec: { face: number }, detail: string) => {
    built.push(`rider:${spec.face}:${detail}`);
    return { dispose: () => undefined };
  },
}));

const look = { face: FACES[0], frame: FRAMES[0] } as unknown as RiderLook;

describe('prewarmModels', () => {
  beforeEach(() => {
    built.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal('window', { setTimeout, clearTimeout });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('builds the ride’s models one at a time, the player’s first', async () => {
    prewarmModels(look);
    expect(built).toEqual([]);
    await vi.advanceTimersByTimeAsync(400);
    expect(built).toEqual([`bike:${FRAMES[0]}:game`]);
    await vi.advanceTimersByTimeAsync(400);
    expect(built[1]).toBe(`rider:${FACES[0]}:game`);
    await vi.runAllTimersAsync();
    // Every frame and every face once, all as the ride draws them
    expect(built.filter((b) => b.startsWith('bike:'))).toHaveLength(
      FRAMES.length,
    );
    expect(new Set(built.filter((b) => b.startsWith('rider:'))).size).toBe(
      FACES.length,
    );
    expect(built.every((b) => b.endsWith(':game'))).toBe(true);
  });

  it('stops when asked: the ride began, the look changed', async () => {
    const stop = prewarmModels(look);
    await vi.advanceTimersByTimeAsync(400);
    stop();
    await vi.runAllTimersAsync();
    expect(built).toHaveLength(1);
  });
});
