import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { type PointerEvent, useMemo } from 'react';

import {
  type ProfilePoint,
  nearestOnProfile,
  routeClimb,
} from './route-profile';

const WIDTH = 400;
const HEIGHT = 100;
/** Room for the line's own width above the highest and below the lowest point */
const MARGIN = 6;
/** Metres of altitude shown at least, so a flat route does not look hilly */
const MIN_SPAN = 40;

type Props = {
  profile: ProfilePoint[];
  /** Metres of the whole route: its ends may have no altitude */
  length: number;
  elevationGain: number | null;
  hovered: ProfilePoint | null;
  /** The point under the pointer, to show it on the map */
  onHover: (point: ProfilePoint | null) => void;
};

/** How a route climbs; pointing at it tells where and how high */
export function ElevationProfile({
  profile,
  length,
  elevationGain,
  hovered,
  onHover,
}: Props) {
  const units = useUnits();
  const total = length || profile[profile.length - 1].distance;
  const x = (metres: number) => (metres / total) * WIDTH;
  const { low, high, line } = useMemo(() => {
    const altitudes = profile.map(({ altitude }) => altitude);
    const low = altitudes.reduce((a, b) => Math.min(a, b));
    const high = altitudes.reduce((a, b) => Math.max(a, b));
    const scale = (HEIGHT - 2 * MARGIN) / Math.max(high - low, MIN_SPAN);
    const line = profile
      .map(({ distance, altitude }) => {
        const y = HEIGHT - MARGIN - (altitude - low) * scale;
        return `${((distance / total) * WIDTH).toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return { low, high, line };
  }, [profile, total]);

  const climb = useMemo(
    () => routeClimb(profile, elevationGain),
    [profile, elevationGain],
  );

  const height = (metres: number) =>
    `${units.elevation(metres)} ${units.elevationLabel}`;
  const distance = (metres: number) =>
    `${units.formatDist(metres)} ${units.distanceUnit}`;
  const range = `${height(low)} – ${height(high)}`;

  const facts = [
    [m.elevation_gain(), height(climb.gain)],
    [m.elevation_loss(), height(climb.loss)],
    [
      m.training_route_steepest(),
      new Intl.NumberFormat(getLocale(), {
        style: 'percent',
        maximumFractionDigits: 1,
      }).format(climb.steepest),
    ],
  ];

  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    onHover(nearestOnProfile(profile, share * total));
  };

  return (
    <div className="space-y-1" data-route-profile>
      <p className="text-sm font-medium">{m.training_route_profile()}</p>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${m.training_route_profile()}: ${range}`}
        className="h-24 w-full touch-pan-y"
        // A tap moves no pointer
        onPointerDown={point}
        onPointerMove={point}
        onPointerLeave={() => onHover(null)}
      >
        <polygon
          points={`${x(profile[0].distance)},${HEIGHT} ${line} ${x(profile[profile.length - 1].distance)},${HEIGHT}`}
          className="fill-chart-2/20"
        />
        <polyline
          points={line}
          vectorEffect="non-scaling-stroke"
          className="fill-none stroke-chart-2 stroke-2"
        />
        {hovered && (
          <line
            x1={x(hovered.distance)}
            x2={x(hovered.distance)}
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
          {hovered
            ? `${distance(hovered.distance)} · ${height(hovered.altitude)}`
            : distance(total)}
        </span>
      </p>
      <dl className="grid grid-cols-3 gap-3 pt-2" data-route-climb>
        {facts.map(([name, value]) => (
          <div key={name} className="flex flex-col justify-between">
            <dt className="text-xs text-muted-foreground">{name}</dt>
            <dd className="text-sm font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
