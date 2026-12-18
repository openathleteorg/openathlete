import { describe, expect, it } from 'vitest';

import { createRelief } from './relief';
import { buildRoads } from './roads';
import { poseOnRoute } from './route-follower';
import { ROUTES, buildRoute } from './routes';

/**
 * Riding every route at an even pace, as the renderer places the rider:
 * in the right-hand lane, pointing along it. On screen the pace must stay
 * even, and the bike point where it goes
 */
describe('riding a route', () => {
  const relief = createRelief(20261117);
  const roads = buildRoads(relief);
  const byId = new Map(roads.map((road) => [road.edge.id, road]));
  const lane = (route: ReturnType<typeof buildRoute>, d: number) =>
    poseOnRoute(route, d);

  for (const definition of ROUTES)
    it(`keeps an even pace and a straight bike on ${definition.id}`, () => {
      const route = buildRoute(definition, byId);
      const length = route.points[route.points.length - 1].distanceM;
      const speed = 10;
      const dt = 1 / 30;
      let worstPace = 0;
      let worstAngle = 0;
      let previous = lane(route, 0);
      for (let d = speed * dt; d < length - 3; d += speed * dt) {
        const at = lane(route, d);
        const step = Math.hypot(at.x - previous.x, at.z - previous.z);
        worstPace = Math.max(worstPace, Math.abs(step / (speed * dt) - 1));
        // The bike's heading half way through the step, against where the
        // step goes: on a tight bend the chord turns away from either end
        const heading = lane(route, d - (speed * dt) / 2).heading;
        const going = Math.atan2(at.z - previous.z, at.x - previous.x);
        let off = Math.abs(heading - going) % (2 * Math.PI);
        off = Math.min(off, 2 * Math.PI - off);
        worstAngle = Math.max(worstAngle, off);
        previous = at;
      }
      // No lurch: the pace on screen within a few percent of the ridden
      // one; the bike within a few degrees of where it goes
      expect(worstPace).toBeLessThan(0.1);
      expect(worstAngle).toBeLessThan((5 * Math.PI) / 180);
    });
});
