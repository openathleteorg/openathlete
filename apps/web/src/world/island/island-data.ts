import { type Heightfield, buildHeightfield } from './heightfield';
import { type Relief, createRelief } from './relief';
import { type RoadSegment, buildRoads } from './roads';
import { type IslandRoute, ROUTES, buildRoute } from './routes';
import {
  type Biome,
  type Placement,
  createBiome,
  scatterScenery,
} from './scatter';

/** Everything the island is drawn and ridden from, generated from a seed */
export interface IslandData {
  seed: number;
  relief: Relief;
  roads: RoadSegment[];
  routes: IslandRoute[];
  field: Heightfield;
  biome: Biome;
  scenery: Placement[];
  /** ms spent on each stage, for the explorer */
  timings: Record<string, number>;
}

export function generateIsland(seed: number): IslandData {
  const timings: Record<string, number> = {};
  const time = <T>(name: string, run: () => T): T => {
    const start = performance.now();
    const result = run();
    timings[name] = Math.round(performance.now() - start);
    return result;
  };
  const relief = createRelief(seed);
  const roads = time('roads', () => buildRoads(relief));
  const segments = new Map(roads.map((road) => [road.edge.id, road]));
  const routes = time('routes', () =>
    ROUTES.map((route) => buildRoute(route, segments)),
  );
  const field = time('terrain', () => buildHeightfield(relief, roads));
  const biome = createBiome(seed);
  const scenery = time('scenery', () => scatterScenery(field, biome, seed));
  return { seed, relief, roads, routes, field, biome, scenery, timings };
}
