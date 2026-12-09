import { describe, expect, it } from 'vitest';

import { findCrossings, streamsFromBaked, traceStreams } from './streams';

/**
 * A tilted valley: the land falls to the sea at +z, and towards a valley
 * floor along x = 0. Water must gather there and run down it.
 */
function valley(size: number, cell: number, origin: number) {
  const heights = new Float32Array(size * size);
  for (let j = 0; j < size; j += 1)
    for (let i = 0; i < size; i += 1) {
      const x = origin + i * cell;
      const z = origin + j * cell;
      // The sea beyond z = 1500
      heights[j * size + i] = (1500 - z) * 0.08 + Math.abs(x) * 0.12;
    }
  return heights;
}

describe('the streams', () => {
  const size = 161;
  const cell = 20;
  const origin = -1600;
  const heights = valley(size, cell, origin);
  // Far from the lake of the island's plan: nothing here is lake
  const streams = streamsFromBaked(
    traceStreams(heights, size, cell, origin + 20000),
  );

  it('finds the valley and follows its floor down to the sea', () => {
    expect(streams.length).toBeGreaterThan(0);
    const main = streams.reduce((a, b) =>
      a.distances[a.distances.length - 1] > b.distances[b.distances.length - 1]
        ? a
        : b,
    );
    const n = main.xs.length;
    // Down the valley floor, a few metres of meander either way
    for (let k = 0; k < n; k += 10)
      expect(Math.abs(main.xs[k] - 20000)).toBeLessThan(40);
    // Downhill all the way: the bed never rises
    for (let k = 1; k < n; k += 1)
      expect(main.beds[k]).toBeLessThanOrEqual(main.beds[k - 1] + 1e-6);
    // Wider as it gathers water
    expect(main.widths[n - 1]).toBeGreaterThanOrEqual(main.widths[0]);
  });

  it('bridges a stream where it crosses a road', () => {
    const main = streams[0];
    const k = Math.floor(main.xs.length / 2);
    // A straight road across it, sampled every 4 m like the island's
    const xs = Float32Array.from(
      { length: 101 },
      (_, i) => main.xs[k] - 200 + i * 4,
    );
    const road = {
      xs,
      zs: new Float32Array(xs.length).fill(main.zs[k]),
      ys: new Float32Array(xs.length).fill(main.beds[k] + 3),
      edge: { id: 'test' },
    };
    const crossings = findCrossings([main], [road]);
    expect(crossings).toHaveLength(1);
    expect(crossings[0].span).toBeGreaterThanOrEqual(10);
    expect(crossings[0].y).toBeGreaterThan(crossings[0].bed);
  });
});
