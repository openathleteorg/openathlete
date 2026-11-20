import { useMemo } from 'react';

import type { GateView } from '../island/render/workout-gates';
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

/**
 * The ride without the 3D world, for a machine that cannot draw it: the
 * road ahead as a big profile coloured by its grade, the rider on it, at
 * one scale for the whole route. The HUD's map shows the roads around.
 */
export function FlatRideView({
  route,
  distanceM,
  gates = [],
}: {
  route: Route & { xs?: ArrayLike<number>; zs?: ArrayLike<number> };
  distanceM: number;
  /** The session's changes of step ahead, as the 3D world's gates */
  gates?: GateView[];
}) {
  const length = routeLength(route);
  const d = wrapDistance(route, distanceM);

  const extent = useMemo(() => {
    const heights = route.points.map((p) => p.elevationM);
    return { low: Math.min(...heights), high: Math.max(...heights) };
  }, [route]);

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
    // The whole route's heights set the scale, once: the road ahead keeps
    // its shape as the window slides, a climb never flattens nor swells
    const { low, high } = extent;
    const span = Math.max(80, high - low);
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
  }, [route, extent, length, Math.round(d / 10)]);

  return (
    <div
      className="absolute inset-0 overflow-hidden"
      style={{
        background:
          'radial-gradient(120% 90% at 30% 20%, #17236a 0%, #0b1440 55%, #050c34 100%)',
      }}
      aria-hidden
    >
      {/* Between the HUD's top panels and its power graph, left of the map */}
      <div className="absolute top-[26vh] right-[calc(clamp(15em,24vw,24em)+4.8vw)] bottom-[20vh] left-[2.4vw] flex items-center text-[clamp(11px,1.55vh,22px)] max-sm:top-[46vh] max-sm:right-[2.4vw] max-sm:bottom-[17vh]">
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
          {/* The session's gates: a line of the coming step's colour */}
          {gates.map((gate, i) => {
            const at = (BEHIND + gate.distanceM - distanceM) / (AHEAD + BEHIND);
            if (at < 0 || at > 1) return null;
            return (
              <div
                key={gate.key}
                className="absolute top-0 bottom-0 w-[2px] -translate-x-1/2"
                style={{
                  left: `${at * 100}%`,
                  background: `linear-gradient(to top, ${gate.colour}, transparent)`,
                  boxShadow: `0 0 0.8em ${gate.colour}`,
                }}
              >
                <span
                  className="w-display absolute left-1/2 -translate-x-1/2 rounded-full px-[0.6em] py-[0.15em] text-[0.8em] font-bold whitespace-nowrap text-[#050c34]"
                  // Three rows, so tight intervals' labels do not cover each other
                  style={{ background: gate.colour, top: `${(i % 3) * 1.9}em` }}
                >
                  {gate.label}
                </span>
              </div>
            );
          })}
          {/* The rider: a round dot, outside the stretched SVG */}
          <span
            className="absolute size-[1.4em] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#4cffa9] shadow-[0_0_1.2em_#4cffa9] text-[clamp(11px,1.55vh,22px)]"
            style={{
              left: `${(profile.rider.x / profile.W) * 100}%`,
              top: `${(profile.rider.y / profile.H) * 100}%`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
