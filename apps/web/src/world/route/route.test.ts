import { describe, expect, it } from 'vitest';

import {
  type Route,
  elevationAt,
  gradeAt,
  prototypeLoop,
  routeAscent,
  wrapDistance,
} from './route';

const ramp: Route = {
  id: 'ramp',
  name: 'Ramp',
  loop: false,
  points: [
    { distanceM: 0, elevationM: 0 },
    { distanceM: 1000, elevationM: 50 },
    { distanceM: 2000, elevationM: 50 },
  ],
};

describe('route', () => {
  it('interpolates the elevation', () => {
    expect(elevationAt(ramp, 500)).toBe(25);
    expect(elevationAt(ramp, 1500)).toBe(50);
  });

  it('gives the grade as rise over run', () => {
    expect(gradeAt(ramp, 500)).toBeCloseTo(0.05);
    expect(gradeAt(ramp, 1500)).toBeCloseTo(0);
  });

  it('wraps a loop and stops a line', () => {
    const loop = prototypeLoop();
    expect(wrapDistance(loop, 8500)).toBe(500);
    expect(wrapDistance(ramp, 2500)).toBe(2000);
    expect(elevationAt(loop, 0)).toBeCloseTo(elevationAt(loop, 8000));
  });

  it('climbs at about 5 % on the prototype climb', () => {
    expect(gradeAt(prototypeLoop(), 3600)).toBeCloseTo(0.05, 1);
  });
});

describe('routeAscent', () => {
  it('adds the rises only', () => {
    const route: Route = {
      id: 'test',
      name: 'test',
      loop: false,
      points: [
        { distanceM: 0, elevationM: 100 },
        { distanceM: 100, elevationM: 110 },
        { distanceM: 200, elevationM: 105 },
        { distanceM: 300, elevationM: 125 },
      ],
    };
    expect(routeAscent(route)).toBe(30);
  });
});
