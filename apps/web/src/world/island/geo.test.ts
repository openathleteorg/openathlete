import { describe, expect, it } from 'vitest';

import { ISLAND_ORIGIN, islandToLatLon, placeOnRoute } from './geo';

/** Great-circle distance, m */
function haversine(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
) {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.latitude - a.latitude);
  const dLon = r(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(r(a.latitude)) * Math.cos(r(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}

describe('the island on the map', () => {
  it('keeps true distances: a metre on the island is a metre on the map', () => {
    const origin = islandToLatLon(0, 0);
    expect(origin).toEqual(ISLAND_ORIGIN);
    for (const [x, z] of [
      [5000, 0],
      [0, 3000],
      [-4000, -2500],
    ]) {
      const d = haversine(origin, islandToLatLon(x, z));
      expect(Math.abs(d - Math.hypot(x, z)) / Math.hypot(x, z)).toBeLessThan(
        0.002,
      );
    }
  });

  it('puts the north up and the east right', () => {
    const north = islandToLatLon(0, -1000);
    const east = islandToLatLon(1000, 0);
    expect(north.latitude).toBeGreaterThan(ISLAND_ORIGIN.latitude);
    expect(east.longitude).toBeGreaterThan(ISLAND_ORIGIN.longitude);
  });

  it('follows a route along its line', () => {
    const route = {
      id: 'r',
      name: 'r',
      loop: false,
      points: [
        { distanceM: 0, elevationM: 0 },
        { distanceM: 100, elevationM: 0 },
      ],
      xs: [0, 100],
      zs: [0, 0],
    };
    expect(placeOnRoute(route as never, 40)).toEqual([40, 0]);
  });
});
