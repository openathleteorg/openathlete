import { isValidGpsPoint } from './geoposition';

/**
 * The tile explorer: which squares of the map an athlete has been in.
 *
 * The grid is the one of OpenStreetMap's map tiles at zoom 14, about 1.6 km
 * wide at 47° north: the squares are the same on every map built on it. A
 * tile is visited once a recording enters it. The largest square is the
 * largest block of visited tiles without a gap; the largest cluster is the
 * largest connected group of tiles whose four neighbours are all visited,
 * for those whose square stops at a lake or a closed area.
 *
 * The idea, the zoom and the 500 m rule are VeloViewer's
 * (https://blog.veloviewer.com/veloviewer-explorer-score-and-max-square/).
 * Ours: the whole recording is read rather than a simplified line, and the
 * way between two points is walked in steps, so a fast descent skips none.
 */

/** The zoom of the grid */
export const TILE_ZOOM = 14;
/** Tiles along one side of the world at that zoom */
const TILES_PER_SIDE = 2 ** TILE_ZOOM;
/**
 * Two points further apart than this are not joined: the recording stopped
 * in between (a tunnel, a pause, a lost signal), and nobody knows the way.
 */
export const TILE_MAX_GAP_M = 500;
/** The way between two points is walked in steps of about this length */
const STEP_M = 50;
/** Beyond this latitude the map's projection has no tiles */
const MAX_LATITUDE = 85.0511;

export interface Tile {
  x: number;
  y: number;
}

/** One number for a tile: a set of them is cheap to store and to send */
export const tileKey = (x: number, y: number) => x * TILES_PER_SIDE + y;

export const tileOfKey = (key: number): Tile => ({
  x: Math.floor(key / TILES_PER_SIDE),
  y: key % TILES_PER_SIDE,
});

/** The tile a point lies in */
export function tileOf(latitude: number, longitude: number): Tile {
  const lat = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, latitude));
  const rad = (lat * Math.PI) / 180;
  const x = Math.floor(((longitude + 180) / 360) * TILES_PER_SIDE);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
      TILES_PER_SIDE,
  );
  const clamp = (value: number) =>
    Math.max(0, Math.min(TILES_PER_SIDE - 1, value));
  return { x: clamp(x), y: clamp(y) };
}

/** South-west and north-east corners of a tile, as [latitude, longitude] */
export function tileBounds(
  x: number,
  y: number,
  size = 1,
): [[number, number], [number, number]] {
  const longitude = (column: number) => (column / TILES_PER_SIDE) * 360 - 180;
  const latitude = (row: number) =>
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / TILES_PER_SIDE))) * 180) /
    Math.PI;
  return [
    [latitude(y + size), longitude(x)],
    [latitude(y), longitude(x + size)],
  ];
}

/** Metres between two points, near enough over a few hundred metres */
function metresBetween(a: [number, number], b: [number, number]): number {
  const toRad = Math.PI / 180;
  const north = (b[0] - a[0]) * toRad;
  const east = (b[1] - a[1]) * toRad * Math.cos(((a[0] + b[0]) / 2) * toRad);
  return 6_371_000 * Math.hypot(north, east);
}

/**
 * The tiles a recording went through, as sorted keys. Points are
 * [latitude, longitude]; samples without a position are skipped, and the
 * line is not drawn across a gap of more than TILE_MAX_GAP_M.
 */
export function trackTiles(points: readonly unknown[]): number[] {
  const tiles = new Set<number>();
  let previous: [number, number] | null = null;
  let previousKey = -1;
  for (const point of points) {
    if (!isValidGpsPoint(point)) continue;
    const { x, y } = tileOf(point[0], point[1]);
    const key = tileKey(x, y);
    if (previous && key !== previousKey) {
      const gap = metresBetween(previous, point);
      if (gap <= TILE_MAX_GAP_M) {
        // A corner of a third tile can lie between two points
        const steps = Math.ceil(gap / STEP_M);
        for (let step = 1; step < steps; step++) {
          const share = step / steps;
          const between = tileOf(
            previous[0] + (point[0] - previous[0]) * share,
            previous[1] + (point[1] - previous[1]) * share,
          );
          tiles.add(tileKey(between.x, between.y));
        }
      }
    }
    tiles.add(key);
    previous = point;
    previousKey = key;
  }
  return [...tiles].sort((a, b) => a - b);
}

export interface TileSquare extends Tile {
  /** Tiles along one side; x and y are the north-west tile */
  size: number;
}

/** The largest block of visited tiles without a gap, the first one found */
export function largestSquare(keys: Iterable<number>): TileSquare | null {
  // Side of the largest square whose south-east corner is the tile
  const side = new Map<number, number>();
  let best: TileSquare | null = null;
  // Sorted keys go west to east, and north to south within a column
  for (const key of [...new Set(keys)].sort((a, b) => a - b)) {
    const { x, y } = tileOfKey(key);
    const size =
      1 +
      Math.min(
        side.get(tileKey(x - 1, y)) ?? 0,
        y > 0 ? (side.get(tileKey(x, y - 1)) ?? 0) : 0,
        y > 0 ? (side.get(tileKey(x - 1, y - 1)) ?? 0) : 0,
      );
    side.set(key, size);
    if (!best || size > best.size) {
      best = { x: x - size + 1, y: y - size + 1, size };
    }
  }
  return best;
}

/**
 * The largest connected group of tiles whose four neighbours are visited
 * too, as sorted keys; empty when no tile is surrounded.
 */
export function largestCluster(keys: Iterable<number>): number[] {
  const visited = new Set(keys);
  const neighbours = (key: number) => {
    const { x, y } = tileOfKey(key);
    return [
      x > 0 ? tileKey(x - 1, y) : -1,
      x < TILES_PER_SIDE - 1 ? tileKey(x + 1, y) : -1,
      y > 0 ? tileKey(x, y - 1) : -1,
      y < TILES_PER_SIDE - 1 ? tileKey(x, y + 1) : -1,
    ];
  };
  const surrounded = new Set(
    [...visited].filter((key) =>
      neighbours(key).every((neighbour) => visited.has(neighbour)),
    ),
  );
  const seen = new Set<number>();
  let best: number[] = [];
  for (const start of surrounded) {
    if (seen.has(start)) continue;
    const group = [start];
    seen.add(start);
    for (let at = 0; at < group.length; at++) {
      for (const neighbour of neighbours(group[at])) {
        if (surrounded.has(neighbour) && !seen.has(neighbour)) {
          seen.add(neighbour);
          group.push(neighbour);
        }
      }
    }
    if (group.length > best.length) best = group;
  }
  return best.sort((a, b) => a - b);
}

export interface TileRect {
  left: number;
  top: number;
  size: number;
}

/**
 * Where the visited tiles fall inside one map tile of any zoom, in pixels
 * of that map tile: what a map layer paints. `byParent` groups the visited
 * tiles by their ancestor at the zoom drawn (see groupTiles).
 */
export function tileRects(
  coords: { x: number; y: number; z: number },
  pixels: number,
  visited: ReadonlySet<number>,
  byParent: ReadonlyMap<number, readonly number[]>,
): TileRect[] {
  if (coords.z >= TILE_ZOOM) {
    // The map tile lies inside one tile of the grid
    const shift = coords.z - TILE_ZOOM;
    const key = tileKey(coords.x >> shift, coords.y >> shift);
    return visited.has(key) ? [{ left: 0, top: 0, size: pixels }] : [];
  }
  const shift = TILE_ZOOM - coords.z;
  const size = pixels / 2 ** shift;
  return (byParent.get(tileKey(coords.x, coords.y)) ?? []).map((key) => {
    const { x, y } = tileOfKey(key);
    return {
      left: (x - (coords.x << shift)) * size,
      top: (y - (coords.y << shift)) * size,
      size,
    };
  });
}

/** The visited tiles under each map tile of a lower zoom */
export function groupTiles(
  keys: Iterable<number>,
  zoom: number,
): Map<number, number[]> {
  const groups = new Map<number, number[]>();
  if (zoom >= TILE_ZOOM) return groups;
  const shift = TILE_ZOOM - zoom;
  for (const key of keys) {
    const { x, y } = tileOfKey(key);
    const parent = tileKey(x >> shift, y >> shift);
    const group = groups.get(parent);
    if (group) group.push(key);
    else groups.set(parent, [key]);
  }
  return groups;
}
