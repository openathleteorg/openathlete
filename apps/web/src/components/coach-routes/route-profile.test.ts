import { describe, expect, it } from 'vitest';

import {
  type ProfilePoint,
  nearestOnProfile,
  routeClimb,
  routeProfile,
  slopeLevel,
  stretchSlopes,
} from './route-profile';

/** 0.001° north, about 111 m */
const north = (steps: number) => [51 + steps * 0.001, 13];

const profileOf = (...points: [number, number][]): ProfilePoint[] =>
  points.map(([distance, altitude], index) => ({ index, distance, altitude }));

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

describe('how a route climbs', () => {
  it('keeps the known gain, and takes the loss from it', () => {
    const profile = profileOf([0, 100], [500, 130], [1000, 90]);
    expect(routeClimb(profile, 35)).toMatchObject({ gain: 35, loss: 45 });
  });

  it('counts the gain without the noise when it is not known', () => {
    const profile = profileOf([0, 100], [100, 101], [500, 130], [1000, 100]);
    for (const unknown of [null, 0])
      expect(routeClimb(profile, unknown)).toMatchObject({
        gain: 30,
        loss: 30,
      });
  });

  it('never loses less than nothing', () => {
    const profile = profileOf([0, 100], [1000, 150]);
    expect(routeClimb(profile, 40).loss).toBe(0);
  });

  it('measures the steepest climb over 100 m, not over one jump', () => {
    const slope = profileOf([0, 100], [300, 106], [500, 126], [900, 80]);
    expect(routeClimb(slope, null).steepest).toBeCloseTo(0.1);
    const jump = profileOf([0, 100], [200, 100], [201, 105], [400, 105]);
    expect(routeClimb(jump, null).steepest).toBeCloseTo(0.05);
  });

  it('measures a shorter route over its whole length', () => {
    expect(
      routeClimb(profileOf([0, 100], [50, 105]), null).steepest,
    ).toBeCloseTo(0.1);
  });

  it('has no climb on a way that only goes down', () => {
    const profile = profileOf([0, 100], [500, 60]);
    expect(routeClimb(profile, null)).toEqual({
      gain: 0,
      loss: 40,
      steepest: 0,
    });
  });
});

describe('how steep the stretches of a route are', () => {
  it('goes up, stays flat and goes down', () => {
    const slopes = stretchSlopes(
      profileOf([0, 100], [500, 120], [1000, 120], [1500, 90]),
    );
    expect(slopes.map((slope) => slope.toFixed(3))).toEqual([
      '0.040',
      '0.000',
      '-0.060',
    ]);
  });

  it('spreads a jump between two points over 100 m', () => {
    const jump = profileOf([0, 100], [200, 100], [201, 105], [400, 105]);
    expect(stretchSlopes(jump)[1]).toBeCloseTo(0.05);
  });

  it('is never steeper than the steepest climb, up to both ends', () => {
    const profile = profileOf(
      ...Array.from({ length: 200 }, (_, i): [number, number] => [
        i * 9,
        100 + 12 * Math.sin(i / 7) + (i % 3),
      ]),
    );
    const slopes = stretchSlopes(profile);
    expect(slopes).toHaveLength(199);
    expect(Math.max(...slopes)).toBeLessThanOrEqual(
      routeClimb(profile, null).steepest + 1e-9,
    );
  });

  it('measures a route shorter than 100 m over its whole length', () => {
    expect(stretchSlopes(profileOf([0, 100], [50, 105]))[0]).toBeCloseTo(0.1);
    expect(stretchSlopes(profileOf([50, 100], [50, 105]))).toEqual([0]);
  });

  it('has five levels, and downhill is the lowest', () => {
    const slopes = [-0.2, 0, 0.029, 0.03, 0.06, 0.09, 0.119, 0.12, 0.3];
    expect(slopes.map(slopeLevel)).toEqual([0, 0, 0, 1, 2, 3, 3, 4, 4]);
  });
});
