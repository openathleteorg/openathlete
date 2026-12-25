/**
 * The code of the screens behind the tabs, fetched once the first one has
 * settled: changing tab then never waits for the network.
 */
export function preloadTabs() {
  const load = () => {
    for (const page of [
      () => import('@/pages/dashboard/today'),
      () => import('@/pages/dashboard/calendar'),
      () => import('@/pages/dashboard/statistics'),
      () => import('@/pages/dashboard/messages'),
      () => import('@/pages/dashboard/profile'),
      () => import('@/pages/dashboard/activity'),
      () => import('@/pages/dashboard/coach'),
    ]) {
      // Offline or replaced by a new version: the route asks again when opened
      page().catch(() => undefined);
    }
  };
  const timer = window.setTimeout(load, 1500);
  return () => window.clearTimeout(timer);
}
