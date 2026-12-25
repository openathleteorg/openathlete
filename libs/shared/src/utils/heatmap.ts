import { isValidGpsPoint } from './geoposition';
import { TILE_MAX_GAP_M } from './tile-explorer';

/**
 * The heatmap: every recording drawn as a line, brighter where lines pile
 * up. Each recording is read once into a simplified line (simplifyTrack), so
 * the map gets thousands of them without the full streams.
 */

/**
 * Points closer than this to the simplified line are dropped: about a pixel
 * at zoom 14, where a street is a few pixels wide.
 */
export const TRACK_TOLERANCE_M = 12;

type Point = [number, number];

const EARTH_RADIUS_M = 6_371_000;

/** Douglas–Peucker on a flat projection around the line, iteratively */
function simplify(points: Point[], toleranceM: number): Point[] {
  if (points.length <= 2) return points;
  const toRad = Math.PI / 180;
  const cos = Math.cos(points[0][0] * toRad);
  // Metres east and north of the first point
  const flat = points.map(([lat, lng]) => [
    (lng - points[0][1]) * toRad * cos * EARTH_RADIUS_M,
    (lat - points[0][0]) * toRad * EARTH_RADIUS_M,
  ]);
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    const [ax, ay] = flat[first];
    const [bx, by] = flat[last];
    const dx = bx - ax;
    const dy = by - ay;
    const length2 = dx * dx + dy * dy;
    let farthest = -1;
    let distance = toleranceM;
    for (let i = first + 1; i < last; i++) {
      const [px, py] = flat[i];
      let d: number;
      if (length2 === 0) {
        d = Math.hypot(px - ax, py - ay);
      } else {
        const t = Math.max(
          0,
          Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2),
        );
        d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
      }
      if (d > distance) {
        distance = d;
        farthest = i;
      }
    }
    if (farthest > 0) {
      keep[farthest] = 1;
      stack.push([first, farthest], [farthest, last]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

function metresBetween(a: Point, b: Point): number {
  const toRad = Math.PI / 180;
  const north = (b[0] - a[0]) * toRad;
  const east = (b[1] - a[1]) * toRad * Math.cos(((a[0] + b[0]) / 2) * toRad);
  return EARTH_RADIUS_M * Math.hypot(north, east);
}

/**
 * A recording as simplified lines. Samples without a position are skipped,
 * and a gap of more than TILE_MAX_GAP_M starts a new line: nobody knows the
 * way in between, as for the tile explorer.
 */
export function simplifyTrack(
  points: readonly unknown[],
  toleranceM = TRACK_TOLERANCE_M,
): Point[][] {
  const segments: Point[][] = [];
  let current: Point[] = [];
  for (const point of points) {
    if (!isValidGpsPoint(point)) continue;
    const here: Point = [point[0], point[1]];
    const previous = current[current.length - 1];
    if (previous && metresBetween(previous, here) > TILE_MAX_GAP_M) {
      segments.push(current);
      current = [];
    }
    current.push(here);
  }
  segments.push(current);
  return segments
    .filter((segment) => segment.length >= 2)
    .map((segment) => simplify(segment, toleranceM))
    .filter((segment) => segment.length >= 2);
}

const PRECISION = 1e5;

function encodeNumber(value: number): string {
  let rest = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (rest >= 0x20) {
    out += String.fromCharCode((0x20 | (rest & 0x1f)) + 63);
    rest >>= 5;
  }
  return out + String.fromCharCode(rest + 63);
}

/**
 * Lines in Google's encoded polyline format (5 decimals, about a metre),
 * separated by spaces, which the format never uses.
 */
export function encodeTrack(segments: Point[][]): string {
  return segments
    .map((segment) => {
      let lat = 0;
      let lng = 0;
      let out = '';
      for (const [pointLat, pointLng] of segment) {
        const nextLat = Math.round(pointLat * PRECISION);
        const nextLng = Math.round(pointLng * PRECISION);
        out += encodeNumber(nextLat - lat) + encodeNumber(nextLng - lng);
        lat = nextLat;
        lng = nextLng;
      }
      return out;
    })
    .join(' ');
}

export function decodeTrack(track: string): Point[][] {
  if (!track) return [];
  return track.split(' ').map((encoded) => {
    const points: Point[] = [];
    let index = 0;
    let lat = 0;
    let lng = 0;
    const next = () => {
      let result = 0;
      let shift = 0;
      let byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      return result & 1 ? ~(result >> 1) : result >> 1;
    };
    while (index < encoded.length) {
      lat += next();
      lng += next();
      points.push([lat / PRECISION, lng / PRECISION]);
    }
    return points;
  });
}
