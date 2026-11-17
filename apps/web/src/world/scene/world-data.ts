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

export function generateWorld(route: Route, seed: number): WorldData {
  const path = loopPath(route, seed);
  const index = new RoadIndex(path);
  const terrain = buildTerrain(path, index, seed);
  return { seed, path, terrain, props: placeScenery(terrain, index, seed) };
}
