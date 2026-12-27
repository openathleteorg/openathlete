import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { useMemo } from 'react';

import type { RoutePoint } from '@openathlete/shared';

import { routeDistances } from './planner-state';

const WIDTH = 400;
const HEIGHT = 100;
/** Metres of altitude shown at least, so a flat route does not look hilly */
const MIN_SPAN = 40;

type Props = {
  points: RoutePoint[];
  hovered: number | null;
  /** The point under the pointer, to show it on the map */
  onHover: (index: number | null) => void;
};

/** How the route climbs; pointing at it tells where and how high */
export function ElevationProfile({ points, hovered, onHover }: Props) {
  const units = useUnits();
  const profile = useMemo(() => {
    const altitudes = points.flatMap(([, , altitude]) =>
      altitude === null ? [] : [altitude],
    );
    if (altitudes.length !== points.length) return null;
    const low = altitudes.reduce((a, b) => Math.min(a, b));
    const high = altitudes.reduce((a, b) => Math.max(a, b));
    const distances = routeDistances(points);
    const total = distances.at(-1) || 1;
    const span = Math.max(high - low, MIN_SPAN);
    const line = altitudes
      .map((altitude, i) => {
        const x = (distances[i] / total) * WIDTH;
        const y = HEIGHT - 6 - ((altitude - low) / span) * (HEIGHT - 12);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return { altitudes, distances, total, low, high, line };
  }, [points]);

  if (!profile) {
    return (
      <p className="text-sm text-muted-foreground">
        {m.route_plan_no_altitude()}
      </p>
    );
  }
  const { altitudes, distances, total, low, high, line } = profile;
  const height = (metres: number) =>
    `${units.elevation(metres)} ${units.elevationLabel}`;
  const length = (metres: number) =>
    `${units.formatDist(metres)} ${units.distanceUnit}`;
  const range = `${height(low)} – ${height(high)}`;
  const at = hovered === null ? null : (distances[hovered] / total) * WIDTH;

  return (
    <div className="space-y-1">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${m.route_plan_profile()}: ${range}`}
        className="h-24 w-full touch-pan-y"
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const metres = ((event.clientX - box.left) / box.width) * total;
          const index = distances.findIndex((distance) => distance >= metres);
          onHover(index < 0 ? points.length - 1 : index);
        }}
        onPointerLeave={() => onHover(null)}
      >
        <polygon
          points={`0,${HEIGHT} ${line} ${WIDTH},${HEIGHT}`}
          className="fill-chart-2/20"
        />
        <polyline
          points={line}
          vectorEffect="non-scaling-stroke"
          className="fill-none stroke-chart-2 stroke-2"
        />
        {at !== null && (
          <line
            x1={at}
            x2={at}
            y1={0}
            y2={HEIGHT}
            vectorEffect="non-scaling-stroke"
            className="stroke-foreground"
          />
        )}
      </svg>
      <p className="flex justify-between gap-3 text-xs text-muted-foreground tabular-nums">
        <span>{range}</span>
        <span>
          {hovered === null
            ? length(total)
            : `${length(distances[hovered])}: ${height(altitudes[hovered])}`}
        </span>
      </p>
    </div>
  );
}
