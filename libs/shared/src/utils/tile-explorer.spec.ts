import { describe, expect, it } from 'vitest';

import {
  TILE_ZOOM,
  groupTiles,
  largestCluster,
  largestSquare,
  tileBounds,
  tileKey,
  tileOf,
  tileOfKey,
  tileRects,
  trackTiles,
} from './tile-explorer';

/** The middle of a tile, as [latitude, longitude] */
const centre = (x: number, y: number): [number, number] => {
  const [[south, west], [north, east]] = tileBounds(x, y);
  return [(south + north) / 2, (west + east) / 2];
};

const block = (x: number, y: number, width: number, height = width) =>
  Array.from({ length: width * height }, (_, i) =>
    tileKey(x + (i % width), y + Math.floor(i / width)),
  );

describe('tileOf', () => {
  it('follows the tile scheme of OpenStreetMap', () => {
    // The Zugspitze summit, 47.4211 N 10.9853 E, reckoned by hand:
    // x = (10.9853 + 180) / 360 * 16384 = 8691.9
    // y = (1 - asinh(tan 47.4211°) / pi) / 2 * 16384 = 5734.6
    expect(tileOf(47.4211, 10.9853)).toEqual({ x: 8691, y: 5734 });
    expect(tileOf(0, -180)).toEqual({ x: 0, y: 8192 });
  });

  it('keeps a pole and the date line on the grid', () => {
    expect(tileOf(90, 180)).toEqual({ x: 2 ** TILE_ZOOM - 1, y: 0 });
    expect(tileOf(-90, -180)).toEqual({ x: 0, y: 2 ** TILE_ZOOM - 1 });
  });

  it('gives a tile back from its key and its bounds', () => {
    expect(tileOfKey(tileKey(8691, 5744))).toEqual({ x: 8691, y: 5744 });
    expect(tileOf(...centre(8691, 5744))).toEqual({ x: 8691, y: 5744 });
  });
});

describe('trackTiles', () => {
  it('visits each tile once, whatever the samples in it', () => {
    const [lat, lng] = centre(8691, 5744);
    expect(
      trackTiles([[lat, lng], [], null, [lat + 0.0001, lng], [lat, lng]]),
    ).toEqual([tileKey(8691, 5744)]);
  });

  it('walks the way between two points, through the corner of a third tile', () => {
    // 300 m apart across a corner: the tiles of both ends touch by it only
    const [[, west], [north]] = tileBounds(8691, 5744);
    const from: [number, number] = [north - 0.0002, west - 0.0018];
    const to: [number, number] = [north + 0.0016, west + 0.0002];
    expect(tileOf(...from)).toEqual({ x: 8690, y: 5744 });
    expect(tileOf(...to)).toEqual({ x: 8691, y: 5743 });
    expect(trackTiles([from, to])).toEqual(
      [tileKey(8690, 5744), tileKey(8690, 5743), tileKey(8691, 5743)].sort(
        (a, b) => a - b,
      ),
    );
  });

  it('draws no line across a gap of more than 500 m', () => {
    // Two tiles apart: the one between was not seen
    expect(trackTiles([centre(8691, 5744), centre(8693, 5744)])).toEqual([
      tileKey(8691, 5744),
      tileKey(8693, 5744),
    ]);
  });

  it('has no tile for a recording without a position', () => {
    expect(trackTiles([[], null, [91, 0], [NaN, 3]])).toEqual([]);
  });
});

describe('largestSquare', () => {
  it('is nothing without a tile, and one tile with one', () => {
    expect(largestSquare([])).toBeNull();
    expect(largestSquare([tileKey(5, 7)])).toEqual({ x: 5, y: 7, size: 1 });
  });

  it('finds the square inside a larger, ragged area', () => {
    const tiles = [
      ...block(100, 200, 4, 3),
      ...block(100, 203, 3, 1),
      tileKey(90, 90),
    ];
    expect(largestSquare(tiles)).toEqual({ x: 100, y: 200, size: 3 });
  });

  it('stops at a gap', () => {
    const tiles = block(10, 10, 5).filter((key) => key !== tileKey(12, 12));
    expect(largestSquare(tiles)?.size).toBe(2);
  });

  it('does not join the last row of a column to the first of the next', () => {
    const last = 2 ** TILE_ZOOM - 1;
    expect(
      largestSquare([
        tileKey(3, last),
        tileKey(4, last),
        tileKey(4, 0),
        tileKey(3, 0),
      ])?.size,
    ).toBe(1);
  });
});

describe('largestCluster', () => {
  it('counts the tiles whose four neighbours are visited', () => {
    // A 5 by 5 block: the 3 by 3 inside is surrounded
    expect(largestCluster(block(10, 10, 5))).toEqual(
      block(11, 11, 3).sort((a, b) => a - b),
    );
  });

  it('takes the larger of two groups, and none from a single line', () => {
    const tiles = [...block(10, 10, 3), ...block(50, 50, 4)];
    expect(largestCluster(tiles)).toHaveLength(4);
    expect(largestCluster(block(10, 10, 6, 1))).toEqual([]);
  });

  it('goes round a tile that cannot be reached', () => {
    const tiles = block(10, 10, 7).filter((key) => key !== tileKey(13, 13));
    // The hole takes itself and its four neighbours out of the 5 by 5 inside
    expect(largestCluster(tiles)).toHaveLength(25 - 5);
    expect(largestSquare(tiles)?.size).toBe(3);
  });
});

describe('tileRects', () => {
  const visited = new Set([tileKey(8, 8), tileKey(9, 8), tileKey(8, 9)]);

  it('fills a map tile inside a visited tile', () => {
    const rects = (x: number, y: number) =>
      tileRects({ x, y, z: TILE_ZOOM + 1 }, 256, visited, new Map());
    expect(rects(17, 17)).toEqual([{ left: 0, top: 0, size: 256 }]);
    expect(rects(20, 17)).toEqual([]);
  });

  it('places the visited tiles inside a map tile of a lower zoom', () => {
    const zoom = TILE_ZOOM - 2;
    const byParent = groupTiles(visited, zoom);
    expect(byParent.size).toBe(1);
    expect(tileRects({ x: 2, y: 2, z: zoom }, 256, visited, byParent)).toEqual([
      { left: 0, top: 0, size: 64 },
      { left: 64, top: 0, size: 64 },
      { left: 0, top: 64, size: 64 },
    ]);
    expect(tileRects({ x: 3, y: 2, z: zoom }, 256, visited, byParent)).toEqual(
      [],
    );
  });
});
