import type { Route } from '../route/route';
import { type RoutePath, loopPath } from './route-path';
import { type Prop, placeScenery } from './scenery';
import { RoadIndex, type Terrain, buildTerrain } from './terrain';

/** Everything a world is drawn from, generated from its route and seed */
export interface WorldData {
  seed: number;
  path: RoutePath;
  terrain: Terrain;
  props: Prop[];
}

/** The stages of a world's generation, in order, as the loading screen tells them */
export type WorldStage = 'road' | 'hills' | 'trees';

/**
 * The world, one stage at a time: the caller can yield to the browser
 * between stages and tell the rider what is being built.
 */
export function* generateWorldStages(
  route: Route,
  seed: number,
): Generator<WorldStage, WorldData> {
  yield 'road';
  const path = loopPath(route, seed);
  const index = new RoadIndex(path);
  yield 'hills';
  const terrain = buildTerrain(path, index, seed);
  yield 'trees';
  return { seed, path, terrain, props: placeScenery(terrain, index, seed) };
}

export function generateWorld(route: Route, seed: number): WorldData {
  const stages = generateWorldStages(route, seed);
  for (;;) {
    const step = stages.next();
    if (step.done) return step.value;
  }
}
