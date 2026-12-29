import { Prisma, TrainingRoute } from '@openathlete/database';
import {
  ActivityStream,
  RoutePoint,
  isValidGpsPoint,
} from '@openathlete/shared';

/** How far the simplified line may stray from the track, in metres */
const TOLERANCE = 4;
/** Points of a stored way: far more than a real one needs once simplified */
const MAX_POINTS = 5000;
/**
 * The track is simplified in stretches of this many samples: on a zigzag, one
 * pass over the whole would take time growing with the square of its length.
 */
const STRETCH = 100;
/** A point at least this often, so the altitude profile survives straights */
const MAX_SPACING = 50;
const METRES_PER_DEGREE = 111_195;
// Taken once: under Jest, each lookup on the global Math is slow
const { max, min, sqrt } = Math;

/** Metres east and north of the first point: exact enough over a run */
function project(points: RoutePoint[]): [number, number][] {
  const [lat0, lon0] = points[0];
  const scale = Math.cos((lat0 * Math.PI) / 180);
  return points.map(([lat, lon]) => [
    // The short way round the antimeridian
    (((((lon - lon0 + 540) % 360) + 360) % 360) - 180) *
      METRES_PER_DEGREE *
      scale,
    (lat - lat0) * METRES_PER_DEGREE,
  ]);
}

const distance = (a: [number, number], b: [number, number]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);

function distanceToSegment(
  p: [number, number],
  a: [number, number],
  b: [number, number],
) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  // An out and back closes on itself: the chord is then a point
  const t = length
    ? min(1, max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length))
    : 0;
  const x = p[0] - a[0] - t * dx;
  const y = p[1] - a[1] - t * dy;
  // Called millions of times: Math.hypot is many times slower
  return sqrt(x * x + y * y);
}

/** Ramer-Douglas-Peucker, on a stack: a long run would overflow a recursion */
function simplify(
  points: RoutePoint[],
  tolerance = TOLERANCE,
  spacing = MAX_SPACING,
): RoutePoint[] {
  const plane = project(points);
  const kept = new Uint8Array(points.length);
  const final = points.length - 1;
  const stack: [number, number][] = [];
  for (let start = 0; start < final; start += STRETCH) {
    const end = Math.min(start + STRETCH, final);
    kept[start] = kept[end] = 1;
    stack.push([start, end]);
  }
  while (stack.length) {
    const [start, end] = stack.pop()!;
    let farthest = -1;
    let most = tolerance;
    for (let i = start + 1; i < end; i++) {
      const away = distanceToSegment(plane[i], plane[start], plane[end]);
      if (away > most) {
        most = away;
        farthest = i;
      }
    }
    if (farthest < 0) continue;
    kept[farthest] = 1;
    stack.push([start, farthest], [farthest, end]);
  }

  const result: RoutePoint[] = [];
  let last = 0;
  points.forEach((point, i) => {
    if (!kept[i] && distance(plane[last], plane[i]) < spacing) return;
    result.push(point);
    last = i;
  });
  return result.length > MAX_POINTS
    ? simplify(result, tolerance * 2, spacing * 2)
    : result;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));

/**
 * The way an activity went, without when or how: valid GPS points with their
 * altitude, simplified. Samples without a fix are skipped, so the way goes
 * straight on across a gap. Null when the recording does not go anywhere.
 */
export function routePointsOf(stream: ActivityStream): RoutePoint[] | null {
  const points: RoutePoint[] = [];
  stream.latlng?.forEach((point, i) => {
    if (!isValidGpsPoint(point)) return;
    const altitude = stream.altitude?.[i];
    points.push([
      round(point[0], 6),
      round(point[1], 6),
      typeof altitude === 'number' && Number.isFinite(altitude)
        ? round(altitude, 1)
        : null,
    ]);
  });
  if (points.length < 2) return null;
  const simplified = simplify(points);
  const [first] = simplified;
  return simplified.some(([lat, lon]) => lat !== first[0] || lon !== first[1])
    ? simplified
    : null;
}

/** What a copy of a session takes along of its route */
export const routeCopy = ({
  name,
  distance,
  elevationGain,
  points,
  source,
  recordedAt,
}: TrainingRoute) => ({
  name,
  distance,
  elevationGain,
  points: points as Prisma.InputJsonValue,
  source,
  recordedAt,
});
