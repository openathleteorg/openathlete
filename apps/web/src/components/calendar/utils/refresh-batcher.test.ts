import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRefreshBatcher } from './refresh-batcher';

describe('refresh batcher', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('invalidates each query once for a burst of events', () => {
    const invalidate = vi.fn();
    const batcher = createRefreshBatcher(invalidate, { delayMs: 1000 });
    for (let i = 0; i < 200; i++) {
      batcher.add(['weekly'], ['events'], ['event', i % 2]);
      vi.advanceTimersByTime(10);
    }
    expect(invalidate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(invalidate.mock.calls).toEqual([
      [['weekly']],
      [['events']],
      [['event', 0]],
      [['event', 1]],
    ]);
  });

  it('still refreshes during a long import', async () => {
    const invalidate = vi.fn();
    const batcher = createRefreshBatcher(invalidate, {
      delayMs: 1000,
      maxWaitMs: 5000,
    });
    // An event every 500 ms for 12 s never leaves a quiet second
    for (let t = 0; t < 12_000; t += 500) {
      batcher.add(['weekly']);
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(invalidate).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(invalidate).toHaveBeenCalledTimes(3);
  });

  it('keeps one refresh in flight and refreshes once more for changes received during it', async () => {
    let finish!: () => void;
    const invalidate = vi.fn().mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const batcher = createRefreshBatcher(invalidate);
    batcher.add(['weekly']);
    await vi.advanceTimersByTimeAsync(1000);
    for (let i = 0; i < 30; i++) {
      batcher.add(['weekly']);
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(invalidate).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it('does not restart a refresh after the calendar closes', async () => {
    let finish!: () => void;
    const invalidate = vi.fn().mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const batcher = createRefreshBatcher(invalidate);
    batcher.add(['weekly']);
    await vi.advanceTimersByTimeAsync(1000);
    batcher.add(['weekly']);
    batcher.cancel();
    finish();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('drops pending refreshes when cancelled', () => {
    const invalidate = vi.fn();
    const batcher = createRefreshBatcher(invalidate);
    batcher.add(['weekly']);
    batcher.cancel();
    vi.advanceTimersByTime(10_000);
    expect(invalidate).not.toHaveBeenCalled();
  });
});
