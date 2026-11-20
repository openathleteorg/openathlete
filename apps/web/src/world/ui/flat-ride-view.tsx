import { useMemo } from 'react';

import { COAST } from '../island/plan';
import {
  type Route,
  elevationAt,
  routeLength,
  wrapDistance,
} from '../route/route';

/** m of road ahead the big profile shows, and behind */
const AHEAD = 3000;
const BEHIND = 600;

/** The grade's colour: mint on the flat, then yellow, orange, red */
function gradeColour(grade: number) {
  if (grade < 0.03) return '#4cffa9';
  if (grade < 0.06) return '#ffd23f';
  if (grade < 0.09) return '#ff8a3d';
  return '#ff4e5b';
}

/** The coast as a smooth closed path, in the map's frame */
function coastPath(project: (x: number, z: number) => [number, number]) {
  const p = COAST.map(([x, z]) => project(x, z));
  const n = p.length;
  let d = '';
  for (let i = 0; i < n; i += 1) {
    const a = p[i];
    const b = p[(i + 1) % n];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    d += i === 0 ? `M${mid[0]} ${mid[1]}` : '';
    const c = p[(i + 1) % n];
    const e = p[(i + 2) % n];
    d += ` Q${c[0]} ${c[1]} ${(c[0] + e[0]) / 2} ${(c[1] + e[1]) / 2}`;
  }
  return `${d} Z`;
}

/**
 * The ride without the 3D world, for a machine that cannot draw it: the
 * road ahead as a big profile coloured by its grade, the rider on it, and
 * the island's map with the route and where the rider is. The HUD sits on
 * top as in the world.
 */
export function FlatRideView({
  route,
  distanceM,
}: {
  route: Route & { xs?: ArrayLike<number>; zs?: ArrayLike<number> };
  distanceM: number;
}) {
  const length = routeLength(route);
  const d = wrapDistance(route, distanceM);

  // The map: the island fitted in its box, the route over it
  const map = useMemo(() => {
    const size = 600;
    const scale = size / 11800;
    const project = (x: number, z: number): [number, number] => [
      +(size / 2 + x * scale).toFixed(1),
      +(size / 2 + z * scale - 40).toFixed(1),
    ];
    const line =
      route.xs && route.zs
        ? Array.from(route.xs, (x, i) => project(x, route.zs![i]))
            .map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`)
            .join(' ')
        : '';
    return { size, project, coast: coastPath(project), line };
  }, [route]);
  const here = (() => {
    if (!route.xs || !route.zs) return null;
    const points = route.points;
    let k = 0;
    while (k < points.length - 2 && points[k + 1].distanceM < d) k += 1;
    return map.project(route.xs[k], route.zs[k]);
  })();

  // The big profile: the road from a little behind to 3 km ahead
  const profile = useMemo(() => {
    const from = d - BEHIND;
    const to = d + AHEAD;
    const step = 25;
    const samples: { s: number; y: number }[] = [];
    for (let s = from; s <= to; s += step) {
      const inside = route.loop || (s >= 0 && s <= length);
      samples.push({
        s,
        y: elevationAt(route, inside ? s : Math.min(Math.max(s, 0), length)),
      });
    }
    const low = Math.min(...samples.map((p) => p.y));
    const high = Math.max(...samples.map((p) => p.y));
    // At least 60 m tall: a flat road stays flat on the screen
    const span = Math.max(60, high - low);
    const base = low - (span - (high - low)) / 2;
    const W = 1000;
    const H = 300;
    const x = (s: number) => ((s - from) / (to - from)) * W;
    const y = (e: number) => H - 30 - ((e - base) / span) * (H - 80);
    const pieces = samples.slice(1).map((p, i) => {
      const a = samples[i];
      const grade = (p.y - a.y) / step;
      return {
        d: `M${x(a.s)} ${y(a.y)} L${x(p.s)} ${y(p.y)} L${x(p.s)} ${H} L${x(a.s)} ${H} Z`,
        fill: gradeColour(grade),
        past: p.s <= d,
      };
    });
    // A line every kilometre
    const ticks: { x: number }[] = [];
    for (let k = Math.ceil(from / 1000); k * 1000 <= to; k += 1)
      ticks.push({ x: x(k * 1000) });
    return {
      W,
      H,
      pieces,
      ticks,
      rider: { x: x(d), y: y(elevationAt(route, d)) },
      line: samples
        .map((p, i) => `${i ? 'L' : 'M'}${x(p.s)} ${y(p.y)}`)
        .join(' '),
    };
    // Rebuilt every 10 m ridden: smooth enough at a ride's speed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, length, Math.round(d / 10)]);

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={{
        background:
          'radial-gradient(120% 90% at 30% 20%, #17236a 0%, #0b1440 55%, #050c34 100%)',
      }}
      aria-hidden
    >
      <div className="absolute top-[18vh] right-[3vw] bottom-[22vh] left-[3vw] flex items-center gap-[3vw]">
        <div className="relative h-full min-w-0 flex-[2]">
          <svg
            viewBox={`0 0 ${profile.W} ${profile.H}`}
            preserveAspectRatio="none"
            className="absolute inset-0 size-full"
          >
            {profile.pieces.map((p, i) => (
              <path
                key={i}
                d={p.d}
                fill={p.fill}
                opacity={p.past ? 0.25 : 0.85}
              />
            ))}
            <path
              d={profile.line}
              fill="none"
              stroke="#eef2ff"
              strokeWidth={2.5}
              vectorEffect="non-scaling-stroke"
            />
            {profile.ticks.map((t) => (
              <g key={t.x}>
                <line
                  x1={t.x}
                  x2={t.x}
                  y1={0}
                  y2={profile.H}
                  stroke="#eef2ff"
                  strokeOpacity={0.12}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            ))}
            <line
              x1={profile.rider.x}
              x2={profile.rider.x}
              y1={0}
              y2={profile.H}
              stroke="#eef2ff"
              strokeOpacity={0.5}
              strokeDasharray="4 6"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {/* The rider: a round dot, outside the stretched SVG */}
          <span
            className="absolute size-[1.4em] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#4cffa9] shadow-[0_0_1.2em_#4cffa9] text-[clamp(11px,1.55vh,22px)]"
            style={{
              left: `${(profile.rider.x / profile.W) * 100}%`,
              top: `${(profile.rider.y / profile.H) * 100}%`,
            }}
          />
        </div>
        <svg
          viewBox={`0 0 ${map.size} ${map.size * 0.62}`}
          className="hidden h-full max-h-[46vh] flex-1 md:block"
        >
          <path
            d={map.coast}
            fill="#1e2a66"
            stroke="#6ec1fc"
            strokeOpacity={0.4}
          />
          <path
            d={map.line}
            fill="none"
            stroke="#6ec1fc"
            strokeWidth={3}
            strokeLinejoin="round"
          />
          {here && (
            <>
              <circle
                cx={here[0]}
                cy={here[1]}
                r={11}
                fill="#4cffa9"
                opacity={0.3}
              />
              <circle cx={here[0]} cy={here[1]} r={5.5} fill="#eef2ff" />
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
