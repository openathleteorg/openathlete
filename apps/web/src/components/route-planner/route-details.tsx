import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { cn } from '@/utils/shadcn';

import type { PlannedRouteDto, RouteSurface } from '@openathlete/shared';

import { Skeleton } from '../ui/skeleton';
import { ElevationProfile } from './elevation-profile';
import { percent } from './percent';
import { SURFACE_STYLES } from './surfaces';

type Props = Pick<
  PlannedRouteDto,
  'points' | 'distance' | 'ascent' | 'descent' | 'grade'
> & {
  /** Undefined while they are looked up */
  surfaces: RouteSurface[] | undefined;
  hovered: number | null;
  onHover: (index: number | null) => void;
  /** Room for the numbers in one row */
  wide?: boolean;
};

/** How long and hilly a route is, and what it runs on */
export function RouteDetails({
  points,
  distance,
  ascent,
  descent,
  grade,
  surfaces,
  hovered,
  onHover,
  wide = false,
}: Props) {
  const units = useUnits();
  const height = (metres: number | null) =>
    metres === null
      ? '–'
      : `${units.elevation(metres)} ${units.elevationLabel}`;
  const facts: [string, string][] = [
    [m.distance(), `${units.formatDist(distance)} ${units.distanceUnit}`],
    [m.elevation_gain(), height(ascent)],
    [m.route_plan_descent(), height(descent)],
    [m.route_plan_steepest(), grade === null ? '–' : percent(grade, 1)],
  ];

  return (
    <div className="space-y-5" data-route-details>
      <dl className={cn('grid grid-cols-2 gap-3', wide && 'md:grid-cols-4')}>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-sm text-muted-foreground">{name}</dt>
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="space-y-2">
        <h2 className="text-sm font-medium">{m.route_plan_profile()}</h2>
        <ElevationProfile points={points} hovered={hovered} onHover={onHover} />
      </div>

      <div className="space-y-2" aria-busy={!surfaces} data-route-surfaces>
        <h2 className="text-sm font-medium">{m.route_plan_ground()}</h2>
        {!surfaces ? (
          <Skeleton className="h-2.5 w-full rounded-full" />
        ) : surfaces.length ? (
          <Surfaces surfaces={surfaces} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {m.route_plan_ground_none()}
          </p>
        )}
      </div>
    </div>
  );
}

function Surfaces({ surfaces }: { surfaces: RouteSurface[] }) {
  return (
    <>
      <div
        aria-hidden
        className="flex h-2.5 gap-0.5 overflow-hidden rounded-full"
      >
        {surfaces.map(({ group, share }) => (
          <span
            key={group}
            className={SURFACE_STYLES[group].fill}
            style={{ flexGrow: share }}
          />
        ))}
      </div>
      <ul className="space-y-1 text-sm">
        {surfaces.map(({ group, share }) => (
          <li key={group} className="flex items-center gap-2">
            <span
              className={cn(
                'size-2.5 shrink-0 rounded-full',
                SURFACE_STYLES[group].fill,
              )}
            />
            <span className="min-w-0 flex-1">
              {SURFACE_STYLES[group].label()}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {share < 1 ? `< ${percent(1)}` : percent(share)}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
