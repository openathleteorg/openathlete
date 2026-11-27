import type { Page } from '@playwright/test';

const DAY_MS = 24 * 3600 * 1000;

/**
 * Moves today's date, as `new Date()` reads it, to `day`. Date.now() keeps
 * the real time: the app checks its tokens against it, and a whole clock
 * moved a month ahead would find them expired and sign out.
 */
export async function fakeToday(page: Page, day: string) {
  await page.addInitScript((target) => {
    const RealDate = Date;
    const shift = new RealDate(target).getTime() - RealDate.now();
    window.Date = new Proxy(RealDate, {
      construct: (target, args: unknown[]) =>
        args.length === 0
          ? new target(RealDate.now() + shift)
          : Reflect.construct(target, args),
    });
  }, day);
}

/**
 * The year the runs land in, and how many days ago to import them: in the
 * first days of January they go to the year that just ended, so the review
 * always has its 10 activities.
 */
export function reviewYear() {
  const now = new Date();
  const dayOfYear = Math.floor(
    (now.getTime() - Date.UTC(now.getUTCFullYear(), 0, 1)) / DAY_MS,
  );
  return dayOfYear > 12
    ? { year: now.getUTCFullYear(), firstDaysAgo: 1 }
    : { year: now.getUTCFullYear() - 1, firstDaysAgo: dayOfYear + 1 };
}
