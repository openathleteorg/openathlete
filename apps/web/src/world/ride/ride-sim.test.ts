import { describe, expect, it } from 'vitest';

import { airDensity } from '../physics/air';
import { steadySpeed } from '../physics/cycling-model';
import type { Route, RoutePoint } from '../route/route';
import { advanceRide, initialRide, riderSetup } from './ride-sim';

describe('ride simulation', () => {
  // 8 km at 120 m: flat for 3 km, 1.2 km at 5 %, back down, flat again
  const points: RoutePoint[] = [];
  for (let d = 0; d <= 8000; d += 50) {
    const climb =
      d < 3000
        ? 0
        : d < 4200
          ? ((d - 3000) / 1200) * 60
          : d < 5600
            ? 60 * (1 - (d - 4200) / 1400)
            : 0;
    points.push({ distanceM: d, elevationM: 120 + climb });
  }
  const route: Route = { id: 'test', name: 'test', loop: true, points };
  const rider = riderSetup(72);

  it('rides the flat at the steady speed of the power', () => {
    let ride = initialRide();
    for (let i = 0; i < 60 * 60; i += 1)
      ride = advanceRide(ride, route, rider, 200, 1 / 60);
    // The start of the loop rolls by a few metres only
    const flat = steadySpeed(200, rider, {
      grade: 0,
      airDensity: airDensity(120),
    });
    expect(ride.speedMs).toBeGreaterThan(flat * 0.85);
    expect(ride.speedMs).toBeLessThan(flat * 1.15);
    expect(ride.workJ).toBeCloseTo(200 * 60, -1);
  });

  it('climbs the loop and counts the ascent once per lap', () => {
    let ride = initialRide();
    while (ride.distanceM < 8000)
      ride = advanceRide(ride, route, rider, 250, 0.25);
    // The one climb of the lap: 60 m
    expect(ride.ascentM).toBeCloseTo(60, 0);
  });
});
