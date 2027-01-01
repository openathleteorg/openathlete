import { routePointsOf } from './training-route';

/** A point every `step` metres north, from a start near Dresden */
const north = (count: number, step: number) =>
  Array.from({ length: count }, (_, i) => [51 + (i * step) / 111_195, 13.7]);

describe('routePointsOf', () => {
  it('keeps a point at least every 50 m of a straight, with its altitude', () => {
    const points = routePointsOf({
      latlng: north(1001, 1),
      altitude: Array.from({ length: 1001 }, (_, i) => 100 + i / 10),
    })!;
    expect(points.length).toBeGreaterThanOrEqual(20);
    expect(points.length).toBeLessThanOrEqual(23);
    expect(points[0]).toEqual([51, 13.7, 100]);
    expect(points[points.length - 1][2]).toBe(200);
  });

  it('keeps the corners, and the far end of an out and back', () => {
    const out = north(16, 2);
    const points = routePointsOf({ latlng: [...out, ...[...out].reverse()] })!;
    expect(points).toHaveLength(3);
    expect(points[1][0]).toBeCloseTo(out[15][0], 6);
    expect(points[0]).toEqual(points[2]);
  });

  it('skips samples without a fix, and altitudes that are missing', () => {
    expect(
      routePointsOf({
        latlng: [[], [51, 13.7], [], [91, 0], [51.001, 13.7]],
        altitude: [1, 2, 3, 4],
      }),
    ).toEqual([
      [51, 13.7, 2],
      [51.001, 13.7, null],
    ]);
  });

  it('crosses the antimeridian the short way', () => {
    const points = routePointsOf({
      latlng: [
        [-17, 179.9999],
        [-17, 180],
        [-17, -179.9999],
      ],
    });
    expect(points).toHaveLength(2);
  });

  it('is null when the recording goes nowhere', () => {
    expect(routePointsOf({})).toBeNull();
    expect(routePointsOf({ latlng: [[], [51, 13.7]] })).toBeNull();
    expect(
      routePointsOf({ latlng: Array.from({ length: 9 }, () => [51, 13.7]) }),
    ).toBeNull();
  });

  it('simplifies a day-long recording without overflowing', () => {
    const latlng = Array.from({ length: 80_000 }, (_, i) => [
      51 + Math.sin(i / 500) / 100,
      13.7 + i / 100_000,
    ]);
    expect(routePointsOf({ latlng })!.length).toBeLessThanOrEqual(5000);
  });

  it('stays quick and small on a zigzag, where every sample is a corner', () => {
    const latlng = Array.from({ length: 10_000 }, (_, i) => [
      51 + i / 100_000,
      13.7 + (i % 2) / 1000,
    ]);
    // Distances measured, not time: a busy machine must not fail the test
    const sqrt = Math.sqrt;
    let measured = 0;
    Math.sqrt = (x) => {
      measured++;
      return sqrt(x);
    };
    try {
      const points = routePointsOf({ latlng })!;
      expect(points.length).toBeLessThanOrEqual(5000);
    } finally {
      Math.sqrt = sqrt;
    }
    // One pass over the whole track measures thousands per sample
    expect(measured).toBeGreaterThan(0);
    expect(measured / latlng.length).toBeLessThan(500);
  });
});
