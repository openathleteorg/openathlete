import { useMemo } from 'react';

import { type Route, routeLength, wrapDistance } from '../../route/route';

const WIDTH = 1000;
const HEIGHT = 50;

/**
 * The lap's elevation along the bottom of the screen: ridden in mint, to
 * come in sky, the rider a white dot.
 */
export function RouteProfile({
  route,
  distanceM,
  bare = false,
}: {
  route: Route;
  distanceM: number;
  /** Inside another panel: no panel of its own, lower */
  bare?: boolean;
}) {
  const { points, line, area } = useMemo(() => {
    const elevations = route.points.map((point) => point.elevationM);
    const low = Math.min(...elevations);
    const high = Math.max(...elevations);
    const length = routeLength(route);
    const xy = route.points.map((point) => ({
      x: (point.distanceM / length) * WIDTH,
      y: HEIGHT - 4 - ((point.elevationM - low) / Math.max(1, high - low)) * 38,
    }));
    const line = xy
      .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    return {
      points: xy,
      line,
      area: `${line} L${WIDTH} ${HEIGHT} L0 ${HEIGHT} Z`,
    };
  }, [route]);

  const x = (wrapDistance(route, distanceM) / routeLength(route)) * WIDTH;
  // The dot sits on the line: interpolate between the two points around it
  const after = points.findIndex((p) => p.x >= x);
  const a = points[Math.max(0, after - 1)];
  const b = points[Math.max(0, after)];
  const y = b.x === a.x ? a.y : a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y);

  return (
    <div className={bare ? '' : 'w-panel rounded-[1.1em] px-[1em] py-[0.7em]'}>
      <div className={bare ? 'relative h-[2.2em]' : 'relative h-[3.6em]'}>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
          aria-hidden
        >
          <clipPath id="w-profile-done">
            <rect x="0" y="0" width={x} height={HEIGHT} />
          </clipPath>
          <path d={area} fill="rgb(110 193 252 / 0.22)" />
          <path
            d={area}
            fill="rgb(76 255 169 / 0.55)"
            clipPath="url(#w-profile-done)"
          />
          <path
            d={line}
            fill="none"
            stroke="var(--w-sky)"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {/* Outside the stretched SVG, so the dot stays round */}
        <span
          className="absolute size-[0.8em] -translate-x-1/2 -translate-y-1/2 rounded-full bg-white"
          style={{
            left: `${(x / WIDTH) * 100}%`,
            top: `${(y / HEIGHT) * 100}%`,
          }}
          aria-hidden
        />
      </div>
    </div>
  );
}
