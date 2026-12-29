import { describe, expect, it } from 'vitest';

import { nearestOnProfile, routeClimb, routeProfile } from './route-profile';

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

describe('how a route climbs', () => {
  const profileOf = (...points: [number, number][]) =>
    points.map(([distance, altitude], index) => ({
      index,
      distance,
      altitude,
    }));

  it('keeps the known gain, and takes the loss from it', () => {
    const profile = profileOf([0, 100], [500, 130], [1000, 90]);
    expect(routeClimb(profile, 35)).toMatchObject({ gain: 35, loss: 45 });
  });

  it('counts the gain without the noise when it is not known', () => {
    const profile = profileOf([0, 100], [100, 101], [500, 130], [1000, 100]);
    expect(routeClimb(profile, null)).toMatchObject({ gain: 30, loss: 30 });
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
