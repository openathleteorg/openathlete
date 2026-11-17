import { ISLAND_SEED, fetchBaked } from './baked';
import { Ground } from './ground';
import { type HousePlacement, placeHouses } from './places';
import type { PlanNode } from './plan';
import { type RoadSegment, roadsFromBaked } from './roads';
import { type IslandRoute, ROUTES, buildRoute } from './routes';
import {
  type Biome,
  type Placement,
  createBiome,
  scatterAvenues,
  scatterScenery,
} from './scatter';

/** Everything the island is drawn and ridden from */
export interface IslandData {
  seed: number;
  ground: Ground;
  roads: RoadSegment[];
  routes: IslandRoute[];
  biome: Biome;
  scenery: Placement[];
  houses: HousePlacement[];
  /** Where a junction is, as the baked roads put it */
  nodeAt: (node: PlanNode) => [number, number];
  /** ms spent on each stage, for the explorer */
  timings: Record<string, number>;
}

export type IslandStage = 'road' | 'hills' | 'trees' | 'tyres';

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * The baked island, read back and dressed: routes chained, houses and trees
 * placed. `onStage` hears each stage as it starts, the browser painting in
 * between, so a loading screen can say what is being built.
 */
export async function loadIsland(
  seed = ISLAND_SEED,
  onStage: (stage: IslandStage) => void = () => {},
): Promise<IslandData> {
  const timings: Record<string, number> = {};
  let started = performance.now();
  const lap = (name: string) => {
    timings[name] = Math.round(performance.now() - started);
    started = performance.now();
  };
  onStage('road');
  const baked = await fetchBaked();
  lap('fetch');
  const roads = roadsFromBaked(baked.roads.roads);
  const segments = new Map(roads.map((road) => [road.edge.id, road]));
  const routes = ROUTES.map((route) => buildRoute(route, segments));
  const ground = new Ground(baked.relief, roads, seed);
  lap('roads');
  onStage('hills');
  await nextFrame();
  const houses = placeHouses(ground, roads, seed);
  lap('houses');
  onStage('trees');
  await nextFrame();
  const biome = createBiome(seed);
  const scenery = [
    ...scatterScenery(ground, biome, seed, houses),
    ...scatterAvenues(ground, roads),
  ];
  lap('scenery');
  const nodeAt = (node: PlanNode): [number, number] => {
    const start = roads.find((road) => road.edge.from === node.id);
    if (start) return [start.xs[0], start.zs[0]];
    const end = roads.find((road) => road.edge.to === node.id);
    if (end) return [end.xs[end.xs.length - 1], end.zs[end.zs.length - 1]];
    return node.at;
  };
  return {
    seed,
    ground,
    roads,
    routes,
    biome,
    scenery,
    houses,
    nodeAt,
    timings,
  };
}
