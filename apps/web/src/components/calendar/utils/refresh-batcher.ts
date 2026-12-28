import type { QueryKey } from '@tanstack/react-query';

/**
 * Collects the queries realtime events make stale and invalidates them in one
 * go once the events calm down. A history import sends an event for every
 * activity, hundreds a minute: refetching the calendar for each one exhausted
 * the API's database connections (15/11/2026). `maxWaitMs` still refreshes
 * the screen during a long import. If a refresh is already running, collect
 * the next batch and wait for it to finish to avoid restarting slow requests.
 */
export function createRefreshBatcher(
  invalidate: (queryKey: QueryKey) => void | Promise<unknown>,
  { delayMs = 1000, maxWaitMs = 5000 } = {},
) {
  const pending = new Map<string, QueryKey>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstAt: number | undefined;
  let lastAt: number | undefined;
  let refreshing = false;

  const schedule = () => {
    clearTimeout(timer);
    timer = undefined;
    if (refreshing || firstAt === undefined || lastAt === undefined) return;
    const dueAt = Math.min(lastAt + delayMs, firstAt + maxWaitMs);
    timer = setTimeout(flush, Math.max(0, dueAt - Date.now()));
  };

  const flush = async () => {
    timer = undefined;
    firstAt = undefined;
    lastAt = undefined;
    const keys = [...pending.values()];
    pending.clear();
    refreshing = true;
    try {
      await Promise.allSettled(keys.map(async (key) => invalidate(key)));
    } finally {
      refreshing = false;
      schedule();
    }
  };

  return {
    add(...queryKeys: QueryKey[]) {
      if (!queryKeys.length) return;
      queryKeys.forEach((key) => pending.set(JSON.stringify(key), key));
      const now = Date.now();
      firstAt ??= now;
      lastAt = now;
      schedule();
    },
    /** Drops what is pending: the calendar is gone */
    cancel() {
      clearTimeout(timer);
      timer = undefined;
      firstAt = undefined;
      lastAt = undefined;
      pending.clear();
    },
  };
}
