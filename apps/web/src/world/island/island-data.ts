import { type BakedRoads, ISLAND_SEED, fetchBaked } from './baked';
import { Ground } from './ground';
import { Land } from './land';
import { scatterFans, scatterHerds, scatterVillagers } from './life';
import { LAKE, NODES, type PlanNode } from './plan';
import { junctionRing, planJunctions } from './render/road-mesh';
import { type RoadSegment, junctions, roadsFromBaked } from './roads';
import { PLACE_NAMES, type Roadside, planRoadside } from './roadside';
import { type IslandRoute, ROUTES, buildRoute } from './routes';
import {
  type Farmland,
  type Placement,
  scatterAvenues,
  scatterFarmland,
  scatterScenery,
} from './scatter';
import { type Place, roadSegments } from './segments';
import {
  type Crossing,
  type Stream,
  findCrossings,
  streamsFromBaked,
} from './streams';
import { type Villages, planLandmarks, planVillages } from './villages';

/** Everything the island is drawn and ridden from */
export interface IslandData {
  seed: number;
  ground: Ground;
  roads: RoadSegment[];
  streams: Stream[];
  /** Where the streams pass under the roads */
  crossings: Crossing[];
  routes: IslandRoute[];
  land: Land;
  scenery: Placement[];
  farmland: Farmland;
  /** Herds in the fields, fans at the cols */
  life: Placement[];
  /** The villages: houses, squares, churches, signs */
  villages: Villages;
  /** Poles and wires, signs, walls, viewpoints */
  roadside: Roadside;
  /** Where a junction is, as the baked roads put it */
  nodeAt: (node: PlanNode) => [number, number];
  /** ms spent on each stage, for the explorer */
  timings: Record<string, number>;
}

export type IslandStage = 'road' | 'hills' | 'trees' | 'tyres';

const nextFrame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/**
 * The routes alone, from the roads' file: what the hub lists and a ride
 * without the 3D world follows. Quick, and nothing of the land is built
 */
/** The named places riders know, where the roads reach them */
export function placesOf(roads: RoadSegment[]): Place[] {
  return NODES.filter((node) => PLACE_NAMES[node.id]).map((node) => {
    const start = roads.find((road) => road.edge.from === node.id);
    const end = roads.find((road) => road.edge.to === node.id);
    const [x, z] = start
      ? [start.xs[0], start.zs[0]]
      : end
        ? [end.xs[end.xs.length - 1], end.zs[end.zs.length - 1]]
        : node.at;
    return { x, z, name: PLACE_NAMES[node.id], col: node.place === 'col' };
  });
}

/** A road's line on the island, for the ride's map */
export interface RoadLine {
  xs: Float32Array;
  zs: Float32Array;
}

export async function loadRoutes(
  base = '/world/island',
): Promise<{ routes: IslandRoute[]; roads: RoadLine[] }> {
  const json = (await fetch(`${base}/roads.json`).then((r) =>
    r.json(),
  )) as BakedRoads;
  const roads = roadsFromBaked(json.roads);
  const segments = new Map(roads.map((road) => [road.edge.id, road]));
  const timed = roadSegments(roads, placesOf(roads));
  return {
    routes: ROUTES.map((route) => buildRoute(route, segments, timed)),
    roads: roads.map((road) => ({ xs: road.xs, zs: road.zs })),
  };
}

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
  const timed = roadSegments(roads, placesOf(roads));
  const routes = ROUTES.map((route) => buildRoute(route, segments, timed));
  const streams = streamsFromBaked(baked.roads.streams ?? []);
  const crossings = findCrossings(streams, roads);
  const ground = new Ground(baked.relief, roads, seed, streams, crossings);
  const nodeAt = (node: PlanNode): [number, number] => {
    const start = roads.find((road) => road.edge.from === node.id);
    if (start) return [start.xs[0], start.zs[0]];
    const end = roads.find((road) => road.edge.to === node.id);
    if (end) return [end.xs[end.xs.length - 1], end.zs[end.zs.length - 1]];
    return node.at;
  };

  lap('roads');
  onStage('hills');
  await nextFrame();
  // The junctions levelled: their rounded corners reach past the roads' beds
  ground.addPads(
    junctions(roads)
      .filter((junction) => junction.arms.length >= 3)
      .map((junction) => {
        const [x, z] = nodeAt(NODES.find((node) => node.id === junction.node)!);
        const arm = junction.arms[0];
        const y = arm.road.ys[arm.atEnd ? arm.road.ys.length - 1 : 0];
        return {
          x,
          z,
          dx: 1,
          dz: 0,
          halfWidth: 16,
          halfDepth: 16,
          y: y - 0.12,
          bank: 8,
        };
      }),
  );
  // The lighthouse's yard levelled: the tower, the keeper's house and the
  // yard's wall stand on one level (see structures.ts, 40 m off the cape)
  ground.addPads(
    NODES.filter((node) => node.place === 'lighthouse').map((node) => {
      const [x, z] = nodeAt(node);
      return {
        x: x + 45.5,
        z: z + 10,
        dx: 1,
        dz: 0,
        halfWidth: 11,
        halfDepth: 8.5,
        y: ground.height(x + 40, z + 10),
        bank: 12,
      };
    }),
  );
  // Under the junctions' tarmac, which follows each arm's slope
  ground.addPaved(planJunctions(roads).map(junctionRing));
  const villages = planVillages(ground, roads, nodeAt, seed);
  const landmarks = planLandmarks(ground, nodeAt);
  villages.buildings.push(...landmarks.buildings);
  villages.pads.push(...landmarks.pads);
  // The squares and the houses' footprints levelled into the ground
  ground.addPads(villages.pads);
  lap('villages');
  onStage('trees');
  await nextFrame();
  const clearings = NODES.filter(
    (node) => node.place === 'col' || node.place === 'lighthouse',
  ).map((node) => {
    const [x, z] = nodeAt(node);
    return { x, z, radius: 130 };
  });
  const land = new Land(
    ground,
    streams,
    villages.places,
    LAKE,
    seed,
    clearings,
  );
  const roadside = planRoadside(ground, land, roads, crossings, nodeAt, seed);
  ground.addPads(roadside.pads);
  lap('land');
  const scenery = [
    ...scatterScenery(ground, land, seed, villages.buildings),
    ...scatterAvenues(ground, land, roads),
    ...villages.trees,
  ];
  const farmland = scatterFarmland(ground, land, seed, villages.buildings);
  const life = [
    ...scatterHerds(ground, land, seed),
    ...scatterFans(ground, roads, nodeAt, seed),
    ...scatterVillagers(ground, villages, seed),
  ];
  lap('scenery');
  return {
    seed,
    ground,
    roads,
    streams,
    crossings,
    routes,
    land,
    scenery,
    farmland,
    life,
    villages,
    roadside,
    nodeAt,
    timings,
  };
}
