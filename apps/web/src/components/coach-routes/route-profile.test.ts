import { describe, expect, it } from 'vitest';

import { nearestOnProfile, routeProfile } from './route-profile';

/** 0.001° north, about 111 m */
const north = (steps: number) => [51 + steps * 0.001, 13];

describe('the elevation profile of a route', () => {
  it('places altitudes by distance, not by their number', () => {
    const profile = routeProfile(
      [north(0), north(1), north(10)],
      [100, 120, 90],
      1000,
    )!;
    expect(profile.map(({ distance }) => Math.round(distance))).toEqual([
      0, 100, 1000,
    ]);
    expect(profile.map(({ altitude }) => altitude)).toEqual([100, 120, 90]);
  });

  it('keeps the way across points without an altitude or a position', () => {
    const profile = routeProfile(
      [north(0), north(1), [], north(3), north(4)],
      [100, null, 110, 120, NaN],
      400,
    )!;
    expect(
      profile.map(({ index, distance }) => [index, Math.round(distance)]),
    ).toEqual([
      [0, 0],
      [3, 300],
    ]);
  });

  it('takes sea level for an altitude', () => {
    expect(routeProfile([north(0), north(1)], [0, 0], 100)).toHaveLength(2);
  });

  it('has none without altitudes, or without a way', () => {
    expect(routeProfile([north(0), north(1)], [null, null], 100)).toBeNull();
    expect(routeProfile([north(0), north(1)], [100, null], 100)).toBeNull();
    expect(routeProfile([north(0), north(0)], [100, 100], 100)).toBeNull();
  });

  it('finds the point nearest to the pointer', () => {
    const profile = routeProfile(
      [north(0), north(1), north(10)],
      [100, 120, 90],
      1000,
    )!;
    expect(nearestOnProfile(profile, -20).index).toBe(0);
    expect(nearestOnProfile(profile, 300).index).toBe(1);
    expect(nearestOnProfile(profile, 700).index).toBe(2);
  });
});
