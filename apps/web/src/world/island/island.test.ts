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

  it('never lets two roads cross but at a junction', () => {
    const near = (a: string, b: string) => {
      const ea = EDGES.find((e) => e.id === a)!;
      const eb = EDGES.find((e) => e.id === b)!;
      return [ea.from, ea.to].some((n) => n === eb.from || n === eb.to);
    };
    const crossings: string[] = [];
    for (let i = 0; i < roads.length; i += 1)
      for (let j = i + 1; j < roads.length; j += 1) {
        const a = roads[i];
        const b = roads[j];
        const shared = near(a.edge.id, b.edge.id);
        for (let p = 0; p < a.xs.length; p += 3)
          for (let q = 0; q < b.xs.length; q += 3) {
            const d = Math.hypot(a.xs[p] - b.xs[q], a.zs[p] - b.zs[q]);
            if (d > 9) continue;
            // Roads meeting at a junction run together near it
            if (
              shared &&
              (Math.min(a.distances[p], a.length - a.distances[p]) < 120 ||
                Math.min(b.distances[q], b.length - b.distances[q]) < 120)
            )
              continue;
            crossings.push(`${a.edge.id} × ${b.edge.id}`);
            p = a.xs.length;
            break;
          }
      }
    expect(crossings).toEqual([]);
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
      // Le Puy's and La Garde's short walls reach 13 %; nothing more
      expect(route.maxGrade).toBeLessThan(0.135);
      return route.points[route.points.length - 1].distanceM;
    });
    expect(Math.min(...lengths)).toBeGreaterThan(4000);
    expect(Math.max(...lengths)).toBeGreaterThan(20000);
  });
});
