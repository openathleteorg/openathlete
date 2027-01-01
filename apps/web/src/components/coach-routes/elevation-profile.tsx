import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { ArrowDown, ArrowUp, TrendingUp } from 'lucide-react';
import { type PointerEvent, useMemo, useState } from 'react';

import {
  type ProfilePoint,
  SLOPE_STEPS,
  nearestOnProfile,
  routeClimb,
  slopeLevel,
  stretchSlopes,
} from './route-profile';

const WIDTH = 400;
const HEIGHT = 100;
/** Room for the line's own width above the highest and below the lowest point */
const MARGIN = 6;
/** Metres of altitude shown at least, so a flat route does not look hilly */
const MIN_SPAN = 40;
/** From flat to the steepest, one for each slope level */
const LEVEL_COLORS = [
  { fill: 'fill-slope-1/60', swatch: 'bg-slope-1/60' },
  { fill: 'fill-slope-2/60', swatch: 'bg-slope-2/60' },
  { fill: 'fill-slope-3/60', swatch: 'bg-slope-3/60' },
  { fill: 'fill-slope-4/60', swatch: 'bg-slope-4/60' },
  // Less see-through: a pale dark red is only grey
  { fill: 'fill-slope-5/85', swatch: 'bg-slope-5/85' },
];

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
  const { low, high, line, slopes, areas } = useMemo(() => {
    const altitudes = profile.map(({ altitude }) => altitude);
    const low = altitudes.reduce((a, b) => Math.min(a, b));
    const high = altitudes.reduce((a, b) => Math.max(a, b));
    const scale = (HEIGHT - 2 * MARGIN) / Math.max(high - low, MIN_SPAN);
    const corners = profile.map(({ distance, altitude }) => {
      const y = HEIGHT - MARGIN - (altitude - low) * scale;
      return [((distance / total) * WIDTH).toFixed(1), y.toFixed(1)];
    });
    const slopes = stretchSlopes(profile);
    // One path per colour, however long the route: an element for each
    // stretch would be thousands
    const areas = LEVEL_COLORS.map(() => '');
    let level = -1;
    slopes.forEach((slope, i) => {
      const next = slopeLevel(slope);
      if (next !== level) {
        if (i) areas[level] += `V${HEIGHT}Z`;
        areas[next] += `M${corners[i][0]},${HEIGHT}V${corners[i][1]}`;
        level = next;
      }
      areas[level] += `L${corners[i + 1].join()}`;
    });
    areas[level] += `V${HEIGHT}Z`;
    return { low, high, line: corners.join(' '), slopes, areas };
  }, [profile, total]);
  /** The stretch under the pointer: a point lies between two of them */
  const [stretch, setStretch] = useState(0);

  const climb = useMemo(
    () => routeClimb(profile, elevationGain),
    [profile, elevationGain],
  );

  const height = (metres: number) =>
    `${units.elevation(metres)} ${units.elevationLabel}`;
  const distance = (metres: number) =>
    `${units.formatDist(metres)} ${units.distanceUnit}`;
  const percent = (share: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(getLocale(), {
      maximumFractionDigits: 1,
      ...options,
    }).format(share * 100);
  const range = `${height(low)} – ${height(high)}`;

  const facts = [
    { name: m.elevation_gain(), Icon: ArrowUp, value: height(climb.gain) },
    { name: m.elevation_loss(), Icon: ArrowDown, value: height(climb.loss) },
    {
      name: m.training_route_steepest(),
      Icon: TrendingUp,
      value: m.world_route_max_grade({
        grade: percent(climb.steepest),
      }),
    },
  ];

  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    const metres = share * total;
    const nearest = nearestOnProfile(profile, metres);
    const after =
      profile.indexOf(nearest) - (metres < nearest.distance ? 1 : 0);
    setStretch(Math.min(Math.max(after, 0), slopes.length - 1));
    onHover(nearest);
  };

  return (
    <div className="space-y-1" data-route-profile>
      <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm">
        <p className="font-medium">{m.training_route_profile()}</p>
        <dl className="flex gap-3 tabular-nums" data-route-climb>
          {facts.map(({ name, Icon, value }) => (
            <div key={name} title={name} className="flex items-center gap-1">
              <dt>
                <Icon className="size-3.5 text-muted-foreground" aria-hidden />
                <span className="sr-only">{name}</span>
              </dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${m.training_route_profile()}: ${range}`}
        className="h-24 w-full touch-pan-y"
        // A tap moves no pointer
        onPointerDown={point}
        onPointerMove={point}
        onPointerLeave={(event) => {
          // Lifting a finger keeps the point it chose
          if (event.pointerType === 'mouse') onHover(null);
        }}
      >
        {areas.map(
          (area, level) =>
            area && (
              <path
                key={level}
                d={area}
                // No seams where two colours meet
                shapeRendering="crispEdges"
                className={LEVEL_COLORS[level].fill}
              />
            ),
        )}
        <polyline
          points={line}
          vectorEffect="non-scaling-stroke"
          className="fill-none stroke-foreground/70 stroke-2"
        />
        {hovered && (
          <line
            x1={(hovered.distance / total) * WIDTH}
            x2={(hovered.distance / total) * WIDTH}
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
            ? `${distance(hovered.distance)} · ${height(hovered.altitude)} · ${percent(slopes[stretch], { signDisplay: 'exceptZero' })}${m.percent_symbol()}`
            : distance(total)}
        </span>
      </p>
      <p
        className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular-nums"
        data-route-slopes
      >
        <span>{m.slope()}</span>
        {LEVEL_COLORS.map(({ swatch }, level) => (
          <span key={swatch} className="flex items-center gap-1">
            <span className={`size-2.5 rounded-xs ${swatch}`} aria-hidden />
            {level ? '≥ ' : '< '}
            {percent(SLOPE_STEPS[Math.max(level - 1, 0)])}
            {m.percent_symbol()}
          </span>
        ))}
      </p>
    </div>
  );
}
