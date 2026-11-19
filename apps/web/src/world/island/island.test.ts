import { describe, expect, it } from 'vitest';

import { createRelief } from './relief';
import { EDGES, NODES, PEAK, buildRoads, limitGrade } from './roads';
import { ROUTES, buildRoute } from './routes';

describe('limitGrade', () => {
  it('holds every step under the grade, the ends fixed', () => {
    const distances = Float32Array.from({ length: 11 }, (_, i) => i * 10);
    const ys = Float32Array.from([0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 5]);
    const out = limitGrade(ys, distances, 0.1);
    for (let i = 1; i < out.length; i += 1)
      expect(Math.abs(out[i] - out[i - 1])).toBeLessThanOrEqual(1 + 1e-5);
    expect(out[0]).toBe(0);
    expect(out[10]).toBe(5);
  });
});

describe('the island', () => {
  const relief = createRelief(20261117);
  const roads = buildRoads(relief);
  const segments = new Map(roads.map((road) => [road.edge.id, road]));

  it('joins every road to known junctions', () => {
    const nodes = new Set(NODES.map((node) => node.id));
    for (const edge of EDGES) {
      expect(nodes.has(edge.from)).toBe(true);
      expect(nodes.has(edge.to)).toBe(true);
    }
  });

  it('keeps every road under its grade and above the sea', () => {
    for (const road of roads) {
      for (let i = 1; i < road.ys.length; i += 1) {
        const run = road.distances[i] - road.distances[i - 1];
        expect(Math.abs(road.ys[i] - road.ys[i - 1]) / run).toBeLessThanOrEqual(
          // Its limit on the whole, a ramp a little over it
          road.edge.maxGrade * PEAK + 1e-3,
        );
      }
      expect(Math.min(...road.ys)).toBeGreaterThan(2);
    }
  });

  it('chains every route, from a few kilometres to a long day', () => {
    const lengths = ROUTES.map((definition) => {
      const route = buildRoute(definition, segments);
      // Distances only grow: no leg ridden backwards by mistake
      for (let i = 1; i < route.points.length; i += 1)
        expect(route.points[i].distanceM).toBeGreaterThan(
          route.points[i - 1].distanceM,
        );
      expect(route.loop).toBe(true);
      expect(route.maxGrade).toBeLessThan(0.12);
      return route.points[route.points.length - 1].distanceM;
    });
    expect(Math.min(...lengths)).toBeGreaterThan(4000);
    expect(Math.max(...lengths)).toBeGreaterThan(20000);
  });
});
