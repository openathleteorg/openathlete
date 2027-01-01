import {
  ROUTE_SPORT_GROUPS,
  type RouteSport,
  type RouteSportGroup,
  SPORT_TYPE,
  routeSportGroup,
} from '@openathlete/shared';

/** One sport, or a group of them; neither for every sport */
export type SportFilter = { sport?: RouteSport; group?: RouteSportGroup };

/** What a session of this sport first looks through */
export const filterForSession = (sport?: SPORT_TYPE): SportFilter => ({
  group: (sport && routeSportGroup(sport)) ?? undefined,
});

type WithSport = { sport: RouteSport | null };

/**
 * The kept routes a filter leaves. Those of the session's own sport come
 * first. Those without a sport stay in a group, at its end: every route kept
 * before sports were asked is one, and would seem lost.
 */
export function routesFor<T extends WithSport>(
  routes: T[],
  { sport, group }: SportFilter,
  sessionSport?: SPORT_TYPE,
): T[] {
  const inGroup = (route: T) =>
    !route.sport || !group || routeSportGroup(route.sport) === group;
  const rank = (route: T) =>
    !sessionSport || route.sport === sessionSport ? 0 : route.sport ? 1 : 2;
  return routes
    .filter((route) => (sport ? route.sport === sport : inGroup(route)))
    .sort((a, b) => rank(a) - rank(b));
}

/** The groups worth offering: those with routes, and the one chosen */
export const groupsOf = (
  routes: WithSport[],
  { sport, group }: SportFilter,
): RouteSportGroup[] => {
  const used = new Set([
    group,
    ...[sport, ...routes.map((route) => route.sport)].map(
      (value) => value && routeSportGroup(value),
    ),
  ]);
  return (Object.keys(ROUTE_SPORT_GROUPS) as RouteSportGroup[]).filter((key) =>
    used.has(key),
  );
};
