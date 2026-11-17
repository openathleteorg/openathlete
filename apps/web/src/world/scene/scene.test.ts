import { describe, expect, it } from 'vitest';

import { elevationAt, prototypeLoop, routeLength } from '../route/route';
import { noise2d, rng } from './random';
import { loopPath, poseAt } from './route-path';
import { placeScenery } from './scenery';
import { ROAD_HALF_WIDTH, RoadIndex, buildTerrain, heightAt } from './terrain';

const route = prototypeLoop();
const path = loopPath(route, 42);
const index = new RoadIndex(path);
const terrain = buildTerrain(path, index, 42);

describe('seeded randomness', () => {
  it('draws the same numbers for the same seed', () => {
    const a = rng(7);
    const b = rng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(noise2d(3)(1.3, 2.7)).toBe(noise2d(3)(1.3, 2.7));
  });
});

describe('route path', () => {
  it('is as long as the route and closes on itself', () => {
    let length = 0;
    for (let i = 1; i < path.xs.length; i += 1)
      length += Math.hypot(
        path.xs[i] - path.xs[i - 1],
        path.zs[i] - path.zs[i - 1],
      );
    expect(length).toBeCloseTo(routeLength(route), -1);
    const start = poseAt(path, 0);
    const end = poseAt(path, routeLength(route) - 0.01);
    expect(Math.hypot(start.x - end.x, start.z - end.z)).toBeLessThan(1);
  });

  it('climbs where the profile climbs', () => {
    expect(poseAt(path, 3600).y).toBeCloseTo(elevationAt(route, 3600));
  });

  it('turns smoothly: no kink between two metres of road', () => {
    for (let d = 0; d < routeLength(route); d += 1) {
      const a = poseAt(path, d);
      const b = poseAt(path, d + 1);
      expect(a.dx * b.dx + a.dz * b.dz).toBeGreaterThan(
        Math.cos((5 * Math.PI) / 180),
      );
    }
  });

  it('never crosses itself', () => {
    // Points far apart along the road are far apart on the ground
    for (let i = 0; i < path.xs.length; i += 25)
      for (let j = i + 50; j < path.xs.length - 50; j += 25)
        if (j - i > 50)
          expect(
            Math.hypot(path.xs[i] - path.xs[j], path.zs[i] - path.zs[j]),
          ).toBeGreaterThan(20);
  });
});

describe('terrain', () => {
  it('runs just under the road all along it, edges included', () => {
    for (let d = 0; d < routeLength(route); d += 13)
      for (const offset of [-ROAD_HALF_WIDTH, 0, ROAD_HALF_WIDTH]) {
        const pose = poseAt(path, d);
        const ground = heightAt(
          terrain,
          pose.x - pose.dz * offset,
          pose.z + pose.dx * offset,
        );
        // The asphalt sits 0.25 m above the profile
        expect(ground).toBeLessThan(pose.y + 0.25);
        expect(ground).toBeGreaterThan(pose.y - 1.5);
      }
  });

  it('keeps water below the road', () => {
    for (let d = 0; d < routeLength(route); d += 50)
      expect(poseAt(path, d).y).toBeGreaterThan(terrain.waterLevel);
  });

  it('is the same for the same seed', () => {
    const again = buildTerrain(path, index, 42);
    expect(again.heights).toEqual(terrain.heights);
  });
});

describe('scenery', () => {
  const props = placeScenery(terrain, index, 42);

  it('places a forest, within bounds', () => {
    expect(props.length).toBeGreaterThan(1000);
    expect(props.length).toBeLessThanOrEqual(9000);
  });

  it('keeps the road and the water clear', () => {
    for (const prop of props.slice(0, 2000)) {
      expect(index.nearest(prop.x, prop.z).distance).toBeGreaterThan(
        ROAD_HALF_WIDTH + 3,
      );
      expect(prop.y).toBeGreaterThan(terrain.waterLevel);
    }
  });
});
