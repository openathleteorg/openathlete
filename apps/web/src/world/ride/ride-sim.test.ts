import { describe, expect, it } from 'vitest';

import { airDensity } from '../physics/air';
import { steadySpeed } from '../physics/cycling-model';
import { prototypeLoop } from '../route/route';
import { advanceRide, initialRide, riderSetup } from './ride-sim';

describe('ride simulation', () => {
  const route = prototypeLoop();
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
    expect(ride.ascentM).toBeGreaterThan(60);
    expect(ride.ascentM).toBeLessThan(120);
  });
});
