import { type Pace, breath, pacer } from '../pace';
import { type BakedRoads, ISLAND_SEED, fetchBaked } from './baked';
import { Ground } from './ground';
import { Land, type LandMeasures } from './land';
import { scatterFans, scatterHerds, scatterVillagers } from './life';
import { placesOf } from './places';
import { LAKE, NODES, type PlanNode } from './plan';
import { junctionRing, planJunctions } from './render/road-mesh';
import { type RoadSegment, junctions, roadsFromBaked } from './roads';
import { type Roadside, planRoadside } from './roadside';
import { type IslandRoute, ROUTES, buildRoute } from './routes';
import {
  type Farmland,
  type Placement,
  scatterAvenues,
  scatterFarmland,
  scatterScenery,
  scatterStartGrove,
} from './scatter';
import { roadSegments } from './segments';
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

/** A frame painted, on the page; a worker has none to wait for */
const nextFrame = () =>
  typeof requestAnimationFrame === 'function'
    ? new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    : Promise.resolve();

/**
 * The routes alone, from the roads' file: what the hub lists and a ride
 * without the 3D world follows. Quick, and nothing of the land is built
 */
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

/** The roads, the streams and the bare ground: what everything stands on */
function foundations(
  baked: Awaited<ReturnType<typeof fetchBaked>>,
  seed: number,
) {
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
  return { roads, routes, streams, crossings, ground, nodeAt };
}

type Foundations = ReturnType<typeof foundations>;

/** The junctions and the lighthouse's yard levelled into the ground */
function levelJunctions({ ground, roads, nodeAt }: Foundations) {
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
}

/** The cols' summits and the cape, kept clear of woods */
const clearingsOf = (nodeAt: Foundations['nodeAt']) =>
  NODES.filter(
    (node) => node.place === 'col' || node.place === 'lighthouse',
  ).map((node) => {
    const [x, z] = nodeAt(node);
    return { x, z, radius: 130 };
  });

/**
 * The baked island, read back and dressed: routes chained, houses and trees
 * placed. `onStage` hears each stage as it starts, the browser painting in
 * between, so a loading screen can say what is being built. `onLand` hears
 * the land as soon as it is measured (see island-worker.ts).
 *
 * A second and a half of solid work: the page asks `loadIslandOffPage`
 * for it instead.
 */
export async function loadIsland(
  seed = ISLAND_SEED,
  onStage: (stage: IslandStage) => void = () => {},
  onLand: (land: Land) => void = () => {},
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
  const base = foundations(baked, seed);
  const { roads, routes, streams, crossings, ground, nodeAt } = base;

  lap('roads');
  onStage('hills');
  await nextFrame();
  levelJunctions(base);
  const villages = planVillages(ground, roads, nodeAt, seed);
  const landmarks = planLandmarks(ground, nodeAt);
  villages.buildings.push(...landmarks.buildings);
  villages.pads.push(...landmarks.pads);
  // The squares and the houses' footprints levelled into the ground
  ground.addPads(villages.pads);
  lap('villages');
  onStage('trees');
  await nextFrame();
  const land = new Land(
    ground,
    streams,
    villages.places,
    LAKE,
    seed,
    clearingsOf(nodeAt),
  );
  onLand(land);
  const roadside = planRoadside(ground, land, roads, crossings, nodeAt, seed);
  ground.addPads(roadside.pads);
  // The garden walls were planned before the houses' pads levelled the ground
  for (const wall of villages.walls)
    for (const point of wall) point[1] = ground.height(point[0], point[2]);
  lap('land');
  const scenery = [
    ...scatterScenery(ground, land, seed, villages.buildings),
    ...scatterAvenues(ground, land, roads),
    ...scatterStartGrove(ground, land, roads, seed),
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

/**
 * The island's dressing as it crosses from the worker to the page: plain
 * data. The placements, a quarter of a million of them, go as numbers in a
 * row (as objects, reading them back alone would hold the page) and are
 * made objects again in short turns.
 */
interface PackedPlacements {
  models: string[];
  model: Uint16Array;
  /** x, y, z, rotation, scale */
  at: Float64Array;
}

interface PackedWalls {
  /** Where each wall's points start, and the end of the last */
  starts: Uint32Array;
  points: Float64Array;
}

export interface IslandDressing {
  villages: Villages;
  roadside: Roadside;
  scenery: PackedPlacements;
  farmland: {
    trees: PackedPlacements;
    rows: PackedPlacements;
    bales: PackedPlacements;
    walls: PackedWalls;
  };
  life: PackedPlacements;
  timings: Record<string, number>;
}

function packPlacements(list: Placement[]): PackedPlacements {
  const models: string[] = [];
  const index = new Map<string, number>();
  const model = new Uint16Array(list.length);
  const at = new Float64Array(list.length * 5);
  list.forEach((p, i) => {
    let m = index.get(p.model);
    if (m === undefined) {
      m = models.length;
      models.push(p.model);
      index.set(p.model, m);
    }
    model[i] = m;
    at.set([p.x, p.y, p.z, p.rotation, p.scale], i * 5);
  });
  return { models, model, at };
}

async function unpackPlacements(
  { models, model, at }: PackedPlacements,
  pace: Pace,
): Promise<Placement[]> {
  const list: Placement[] = new Array<Placement>(model.length);
  for (let i = 0; i < model.length; i += 1) {
    const k = i * 5;
    list[i] = {
      model: models[model[i]],
      x: at[k],
      y: at[k + 1],
      z: at[k + 2],
      rotation: at[k + 3],
      scale: at[k + 4],
    };
    if (i % 4096 === 4095) await pace();
  }
  return list;
}

function packWalls(walls: Farmland['walls']): PackedWalls {
  const starts = new Uint32Array(walls.length + 1);
  let count = 0;
  walls.forEach((wall, i) => {
    starts[i] = count;
    count += wall.length;
  });
  starts[walls.length] = count;
  const points = new Float64Array(count * 3);
  walls.forEach((wall, i) =>
    wall.forEach((point, k) => points.set(point, (starts[i] + k) * 3)),
  );
  return { starts, points };
}

function unpackWalls({ starts, points }: PackedWalls): Farmland['walls'] {
  const walls: Farmland['walls'] = [];
  for (let i = 0; i + 1 < starts.length; i += 1) {
    const wall: Farmland['walls'][number] = [];
    for (let k = starts[i]; k < starts[i + 1]; k += 1)
      wall.push([points[k * 3], points[k * 3 + 1], points[k * 3 + 2]]);
    walls.push(wall);
  }
  return walls;
}

/** An island's dressing, packed to cross to the page */
export function packIsland(island: IslandData): IslandDressing {
  return {
    villages: island.villages,
    roadside: island.roadside,
    scenery: packPlacements(island.scenery),
    farmland: {
      trees: packPlacements(island.farmland.trees),
      rows: packPlacements(island.farmland.rows),
      bales: packPlacements(island.farmland.bales),
      walls: packWalls(island.farmland.walls),
    },
    life: packPlacements(island.life),
    timings: island.timings,
  };
}

/** What the island's worker tells the page, in turn */
export type IslandMessage =
  | { stage: IslandStage }
  | { land: LandMeasures }
  | { dressing: IslandDressing }
  | { failed: true };

/**
 * The island, with nearly all of its work done off the page (see
 * island-worker.ts): the worker builds a whole island and sends back what
 * the land measured and everything placed on it. The page builds only the
 * ground (it is asked for heights all ride long, so it lives here) and a
 * land around the worker's measures, in a tenth of a second where it took
 * one and a half. Without workers, or should one fail, built here.
 */
export async function loadIslandOffPage(
  seed = ISLAND_SEED,
  onStage: (stage: IslandStage) => void = () => {},
): Promise<IslandData> {
  if (typeof Worker === 'undefined') return loadIsland(seed, onStage);
  let worker: Worker;
  try {
    worker = new Worker(new URL('./island-worker.ts', import.meta.url), {
      type: 'module',
      name: 'world-island',
    });
  } catch {
    return loadIsland(seed, onStage);
  }
  const measured = new Promise<LandMeasures>((resolve, reject) => {
    worker.addEventListener('message', (event: MessageEvent<IslandMessage>) => {
      if ('land' in event.data) resolve(event.data.land);
      if ('failed' in event.data) reject(new Error('island worker'));
    });
    worker.addEventListener('error', () => reject(new Error('island worker')));
  });
  const dressed = new Promise<IslandDressing>((resolve, reject) => {
    worker.addEventListener('message', (event: MessageEvent<IslandMessage>) => {
      if ('stage' in event.data) onStage(event.data.stage);
      if ('dressing' in event.data) resolve(event.data.dressing);
      if ('failed' in event.data) reject(new Error('island worker'));
    });
    worker.addEventListener('error', () => reject(new Error('island worker')));
  });
  // Heard when they come, awaited below: neither is left unhandled
  measured.catch(() => undefined);
  dressed.catch(() => undefined);
  worker.postMessage({ seed });
  try {
    const pace = pacer();
    const started = performance.now();
    onStage('road');
    const baked = await fetchBaked();
    await pace();
    const base = foundations(baked, seed);
    const { roads, routes, streams, crossings, ground, nodeAt } = base;
    await breath();
    levelJunctions(base);
    const page = Math.round(performance.now() - started);
    const measures = await measured;
    const dressing = await dressed;
    const { villages, roadside } = dressing;
    ground.addPads(villages.pads);
    const land = new Land(
      ground,
      streams,
      villages.places,
      LAKE,
      seed,
      clearingsOf(nodeAt),
      measures,
    );
    ground.addPads(roadside.pads);
    await breath();
    const scenery = await unpackPlacements(dressing.scenery, pace);
    const farmland: Farmland = {
      trees: await unpackPlacements(dressing.farmland.trees, pace),
      rows: await unpackPlacements(dressing.farmland.rows, pace),
      bales: await unpackPlacements(dressing.farmland.bales, pace),
      walls: unpackWalls(dressing.farmland.walls),
    };
    const life = await unpackPlacements(dressing.life, pace);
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
      timings: { ...dressing.timings, page },
    };
  } catch {
    return loadIsland(seed, onStage);
  } finally {
    worker.terminate();
  }
}

export { placesOf };
