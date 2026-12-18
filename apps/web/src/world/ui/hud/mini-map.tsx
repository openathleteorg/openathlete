import { useMemo } from 'react';

import type { RoadLine } from '../../island/island-data';
import { type Route, routeLength, wrapDistance } from '../../route/route';

/** The map's box, in its own units */
const W = 320;
const H = 200;
/** How far round the rider the roads are drawn, m */
const RANGE = 1100;
/** The route ahead drawn bright, m */
const AHEAD = 2600;
/** Road segments are sorted into squares this big, m */
const CELL = 200;

/**
 * The camera over the map: behind the rider and high, looking down the
 * road ahead at a slant, as from a helicopter following the race
 */
const BACK = 170;
const HEIGHT = 190;
const LOOK = 420;
const FOCAL = 330;
const tilt = Math.atan2(HEIGHT, LOOK + BACK);
const cosT = Math.cos(tilt);
const sinT = Math.sin(tilt);
/** The rider's own height on the screen before anchoring: set at 80 % */
const RIDER_UP =
  -((BACK * sinT - HEIGHT * cosT) / (BACK * cosT + HEIGHT * sinT)) * FOCAL;

type MapRoute = Route & { xs?: ArrayLike<number>; zs?: ArrayLike<number> };

/** Where the route is at a distance along it: x, z on the island */
function placeOn(route: MapRoute, distanceM: number): [number, number] {
  const { points } = route;
  const d = wrapDistance(route, distanceM);
  let low = 0;
  let high = points.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (points[mid].distanceM <= d) low = mid;
    else high = mid;
  }
  const a = points[low];
  const b = points[high];
  const t =
    b.distanceM > a.distanceM
      ? (d - a.distanceM) / (b.distanceM - a.distanceM)
      : 0;
  return [
    route.xs![low] + (route.xs![high] - route.xs![low]) * t,
    route.zs![low] + (route.zs![high] - route.zs![low]) * t,
  ];
}

/**
 * The roads round the rider, seen from behind and above at a slant, the
 * way ahead turned up the screen: the route to come bright, the rest of
 * the network faint, only the few kilometres around. Not a whole map:
 * what the next bends and junctions look like
 */
export function MiniMap({
  route,
  roads,
  distanceM,
}: {
  route: MapRoute;
  roads: RoadLine[];
  distanceM: number;
}) {
  // The network's segments, sorted into squares, every second sample
  const cells = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const road of roads)
      for (let k = 0; k + 2 < road.xs.length; k += 2) {
        const ax = road.xs[k];
        const az = road.zs[k];
        const key = `${Math.floor(ax / CELL)},${Math.floor(az / CELL)}`;
        const list = map.get(key) ?? [];
        list.push(ax, az, road.xs[k + 2], road.zs[k + 2]);
        map.set(key, list);
      }
    return map;
  }, [roads]);

  const drawn = useMemo(() => {
    if (!route.xs || !route.zs) return null;
    const length = routeLength(route);
    const [x0, z0] = placeOn(route, distanceM);
    // The heading from a little behind to a little ahead: steady in bends
    const [xa, za] = placeOn(route, distanceM - 15);
    const [xb, zb] = placeOn(route, distanceM + 45);
    const heading = Math.atan2(zb - za, xb - xa);
    const fx = Math.cos(heading);
    const fz = Math.sin(heading);
    /** A point of the island on the screen, or null behind the camera */
    const project = (x: number, z: number): [number, number] | null => {
      const dx = x - x0;
      const dz = z - z0;
      // Right of the way ahead is (-fz, fx), as everywhere on the island
      const right = -dx * fz + dz * fx;
      const ahead = dx * fx + dz * fz + BACK;
      const depth = ahead * cosT + HEIGHT * sinT;
      if (depth < 40) return null;
      const up = ahead * sinT - HEIGHT * cosT;
      return [
        W / 2 + (right / depth) * FOCAL,
        H * 0.8 - (up / depth) * FOCAL - RIDER_UP,
      ];
    };
    const segment = (ax: number, az: number, bx: number, bz: number) => {
      const a = project(ax, az);
      const b = project(bx, bz);
      if (!a || !b) return '';
      return `M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}`;
    };
    let network = '';
    const span = Math.ceil(RANGE / CELL);
    const cx = Math.floor(x0 / CELL);
    const cz = Math.floor(z0 / CELL);
    for (let j = -span; j <= span; j += 1)
      for (let i = -span; i <= span; i += 1) {
        const list = cells.get(`${cx + i},${cz + j}`);
        if (!list) continue;
        for (let k = 0; k < list.length; k += 4) {
          if (Math.hypot(list[k] - x0, list[k + 1] - z0) > RANGE) continue;
          network += segment(list[k], list[k + 1], list[k + 2], list[k + 3]);
        }
      }
    // The route: behind faint, ahead bright, every 20 m
    const line = (from: number, to: number) => {
      let d = '';
      let last: [number, number] | null = null;
      for (let s = from; s <= to; s += 20) {
        if (!route.loop && (s < 0 || s > length)) continue;
        const p = project(...placeOn(route, s));
        if (p && last)
          d += `M${last[0].toFixed(1)} ${last[1].toFixed(1)}L${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
        last = p;
      }
      return d;
    };
    // A grid on the ground every 150 m, turned with the map: the slant reads
    let grid = '';
    const step = 150;
    const gx = Math.round(x0 / step) * step;
    const gz = Math.round(z0 / step) * step;
    for (let k = -7; k <= 7; k += 1)
      for (let j = -7; j < 7; j += 1) {
        grid += segment(
          gx + k * step,
          gz + j * step,
          gx + k * step,
          gz + (j + 1) * step,
        );
        grid += segment(
          gx + j * step,
          gz + k * step,
          gx + (j + 1) * step,
          gz + k * step,
        );
      }
    return {
      grid,
      network,
      behind: line(distanceM - 500, distanceM),
      ahead: line(distanceM, distanceM + AHEAD),
      rider: project(x0, z0),
    };
    // Redrawn every 4 m: smooth at any speed, cheap
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, cells, Math.round(distanceM / 4)]);

  if (!drawn) return null;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" aria-hidden>
      <defs>
        {/* Far off the roads fade into the panel, as into a haze */}
        <linearGradient id="w-map-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.35" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id="w-map-mask">
          <rect width={W} height={H} fill="url(#w-map-fade)" />
        </mask>
      </defs>
      <g mask="url(#w-map-mask)" strokeLinecap="round" fill="none">
        <path
          d={drawn.grid}
          stroke="#6ec1fc"
          strokeOpacity={0.09}
          strokeWidth={1}
        />
        <path
          d={drawn.network}
          stroke="#050c34"
          strokeOpacity={0.6}
          strokeWidth={6}
        />
        <path
          d={drawn.network}
          stroke="#c6cdeb"
          strokeOpacity={0.6}
          strokeWidth={3}
        />
        <path
          d={drawn.behind}
          stroke="#6ec1fc"
          strokeOpacity={0.35}
          strokeWidth={4}
        />
        <path
          d={drawn.ahead}
          stroke="#4cffa9"
          strokeOpacity={0.35}
          strokeWidth={10}
        />
        <path d={drawn.ahead} stroke="#4cffa9" strokeWidth={4} />
      </g>
      {drawn.rider && (
        <g transform={`translate(${drawn.rider[0]} ${drawn.rider[1]})`}>
          <circle r={14} fill="#4cffa9" opacity={0.22} />
          <path
            d="M0 -10 L7.5 7.5 L0 3.5 L-7.5 7.5 Z"
            fill="#fff"
            stroke="#050c34"
            strokeWidth={1.2}
          />
        </g>
      )}
    </svg>
  );
}
