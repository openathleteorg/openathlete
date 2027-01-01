import { useCoachRoutesQuery } from '@/api/coach-route';
import { m } from '@/paraglide/messages';
import { Search } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import type { CoachRouteDto, SPORT_TYPE } from '@openathlete/shared';

import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Skeleton } from '../ui/skeleton';
import { RouteRow } from './route-row';
import { filterForSession, groupsOf, routesFor } from './sport-filter';
import { SportFilterSelect } from './sport-filter-select';

type Props = {
  /** The session's, when planning: its group is shown first */
  sport?: SPORT_TYPE;
  onSelect: (route: CoachRouteDto) => void;
  /** What can be done with a route, beside it */
  actions?: (route: CoachRouteDto) => ReactNode;
};

/** The routes the user keeps, by sport and name */
export function CoachRouteList({ sport, onSelect, actions }: Props) {
  const { data: routes, isPending, refetch } = useCoachRoutesQuery();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState(() => filterForSession(sport));
  const query = search.trim().toLocaleLowerCase();
  const shown =
    routes &&
    routesFor(routes, filter, sport).filter(({ name }) =>
      name.toLocaleLowerCase().includes(query),
    );
  const groups = routes ? groupsOf(routes, filter) : [];

  if (isPending) {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-14 w-full" />
        ))}
      </div>
    );
  }
  if (!routes || !shown) {
    return (
      <div className="space-y-3 py-6 text-center">
        <p className="text-sm text-muted-foreground">
          {m.coach_routes_load_failed()}
        </p>
        <Button variant="outline" onClick={() => refetch()}>
          {m.offline_retry()}
        </Button>
      </div>
    );
  }
  if (routes.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        {m.coach_routes_empty()}
      </p>
    );
  }
  return (
    <div className="min-w-0 space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          className="pl-9"
          placeholder={m.coach_routes_search()}
          aria-label={m.coach_routes_search()}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {groups.length > 0 && (
        <SportFilterSelect
          value={filter}
          onChange={setFilter}
          groups={groups}
        />
      )}
      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {m.coach_routes_no_match()}
        </p>
      ) : (
        <ul className="divide-y">
          {shown.map((route) => (
            <li
              key={route.coachRouteId}
              className="flex items-center gap-1"
              data-coach-route={route.coachRouteId}
            >
              <RouteRow route={route} onClick={() => onSelect(route)} />
              {actions?.(route)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
