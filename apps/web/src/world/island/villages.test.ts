import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { type BakedRoads, decodeRelief } from './baked';
import { Ground } from './ground';
import { Land } from './land';
import { scatterHerds, scatterVillagers } from './life';
import { LAKE, NODES, type PlanNode } from './plan';
import { ROAD_HALF_WIDTH, roadsFromBaked } from './roads';
import { PLACE_NAMES, planRoadside } from './roadside';
import {
  GROUND_TILE,
  scatterFarmland,
  scatterGroundTile,
  scatterScenery,
} from './scatter';
import {
  UNDER_ROAD_CLEARANCE,
  findCrossings,
  streamsFromBaked,
} from './streams';
import { VILLAGES, planVillages } from './villages';

/** The island as baked, read from the app's static files */
function bakedIsland() {
  const base = new URL('../../../public/world/island/', import.meta.url);
  const json = JSON.parse(
    readFileSync(fileURLToPath(new URL('roads.json', base)), 'utf8'),
  ) as BakedRoads;
  const bin = readFileSync(fileURLToPath(new URL('relief.bin', base)));
  const relief = decodeRelief(
    bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength),
    json,
  );
  const roads = roadsFromBaked(json.roads);
  const streams = streamsFromBaked(json.streams ?? []);
  const crossings = findCrossings(streams, roads);
  const ground = new Ground(relief, roads, 20261117, streams, crossings);
  const nodeAt = (node: PlanNode) => node.at;
  return { roads, streams, crossings, ground, nodeAt };
}

describe('the villages and the roadside', () => {
  const { roads, streams, crossings, ground, nodeAt } = bakedIsland();
  const villages = planVillages(ground, roads, nodeAt, 20261117);

  it('gives every village a square and a street of houses', () => {
    expect(villages.squares).toHaveLength(Object.keys(VILLAGES).length);
    for (const place of villages.places) {
      const near = villages.buildings.filter(
        (b) => Math.hypot(b.x - place.x, b.z - place.z) < place.radius,
      );
      expect(near.length).toBeGreaterThan(10);
    }
  });

  it('keeps every building off the roads', () => {
    for (const b of villages.buildings)
      expect(ground.roadDistance(b.x, b.z)).toBeGreaterThan(9);
  });

  it('never builds two houses on the same spot', () => {
    const houses = villages.buildings;
    for (let a = 0; a < houses.length; a += 1)
      for (let b = a + 1; b < houses.length; b += 1)
        expect(
          Math.hypot(houses[a].x - houses[b].x, houses[a].z - houses[b].z),
        ).toBeGreaterThan(4.5);
  });

  it('names each village on the way in and on the way out', () => {
    for (const { name } of Object.values(VILLAGES)) {
      const signs = villages.signs.filter((s) => s.name === name);
      expect(signs.filter((s) => s.end)).toHaveLength(
        signs.filter((s) => !s.end).length,
      );
    }
  });

  it('signs the junctions with real places, and marks the hairpins', () => {
    const land = new Land(ground, streams, villages.places, LAKE, 20261117);
    const roadside = planRoadside(
      ground,
      land,
      roads,
      crossings,
      nodeAt,
      20261117,
    );
    const names = new Set(Object.values(PLACE_NAMES));
    expect(roadside.signposts.length).toBeGreaterThan(10);
    for (const post of roadside.signposts)
      for (const line of post.lines) {
        expect(names.has(line.name)).toBe(true);
        expect(line.km).toBeGreaterThan(0);
      }
    expect(
      roadside.props.filter((p) => p.model.startsWith('Chevrons')).length,
    ).toBeGreaterThan(10);
    // Every col is a place on the signs
    for (const node of NODES)
      if (node.place === 'col') expect(PLACE_NAMES[node.id]).toBeDefined();
  });

  it('parks the cars off the road', () => {
    const cars = villages.props.filter((p) => p.model.startsWith('Car_'));
    expect(cars.length).toBeGreaterThan(20);
    for (const car of cars)
      expect(ground.roadDistance(car.x, car.z)).toBeGreaterThan(
        ROAD_HALF_WIDTH + 2,
      );
  });

  it('puts villagers on the pavements and at the cafés, never on the road nor in the houses', () => {
    const people = scatterVillagers(ground, villages, 20261117);
    const cafes = villages.props.filter((p) => p.model.startsWith('Cafe_'));
    const nearCafe = (p: { x: number; z: number }) =>
      cafes.some((c) => Math.hypot(c.x - p.x, c.z - p.z) < 5);
    expect(people.length).toBeGreaterThan(150);
    // The house fronts stand at the pavement's back, ROAD_HALF_WIDTH + 3.4 out
    const onPavements = people.filter((p) => !nearCafe(p));
    for (const person of people)
      expect(ground.roadDistance(person.x, person.z)).toBeGreaterThan(
        ROAD_HALF_WIDTH + 1,
      );
    for (const person of onPavements)
      expect(ground.roadDistance(person.x, person.z)).toBeLessThan(
        ROAD_HALF_WIDTH + 3.4 - 0.25,
      );
  });

  it('makes the same land again from what a first one measured', () => {
    // As the page does with the measures its worker sends (island-data.ts)
    const first = new Land(ground, streams, villages.places, LAKE, 20261117);
    const copy = structuredClone(first.measures());
    const again = new Land(
      ground,
      streams,
      villages.places,
      LAKE,
      20261117,
      [],
      copy,
    );
    expect(again.crops).toEqual(first.crops);
    for (let k = 0; k < 400; k += 1) {
      const x = ((k * 7919) % 9000) - 4500;
      const z = ((k * 104729) % 9000) - 4500;
      expect(again.slope(x, z)).toBe(first.slope(x, z));
      expect(again.openness(x, z)).toBe(first.openness(x, z));
      expect(again.streamDistance(x, z)).toBe(first.streamDistance(x, z));
      expect(again.groves(x, z)).toBe(first.groves(x, z));
    }
  });

  it('grows no grass on the squares', () => {
    ground.addPads(villages.pads);
    const land = new Land(ground, streams, villages.places, LAKE, 20261117);
    for (const square of villages.squares) {
      const tx = Math.floor(square.x / GROUND_TILE);
      const tz = Math.floor(square.z / GROUND_TILE);
      for (let j = tz - 1; j <= tz + 1; j += 1)
        for (let i = tx - 1; i <= tx + 1; i += 1)
          for (const tuft of scatterGroundTile(ground, land, 20261117, i, j)) {
            const u =
              (tuft.x - square.x) * square.dx + (tuft.z - square.z) * square.dz;
            const v =
              -(tuft.x - square.x) * square.dz +
              (tuft.z - square.z) * square.dx;
            expect(
              Math.abs(u) < square.width / 2 && Math.abs(v) < square.depth / 2,
            ).toBe(false);
          }
    }
  });

  it('grows, farms and grazes nothing under the lake', () => {
    const land = new Land(ground, streams, villages.places, LAKE, 20261117);
    const farmland = scatterFarmland(ground, land, 20261117);
    const placed = [
      ...scatterScenery(ground, land, 20261117),
      ...farmland.trees,
      ...farmland.rows,
      ...scatterHerds(ground, land, 20261117),
    ];
    const drowned = placed.filter(
      (p) =>
        Math.hypot(p.x - LAKE.at[0], p.z - LAKE.at[1]) < LAKE.radius * 1.7 &&
        ground.height(p.x, p.z) < LAKE.level,
    );
    expect(drowned).toEqual([]);
  });

  it('runs every stream under the roads, never over them', () => {
    expect(crossings.length).toBeGreaterThan(20);
    for (const c of crossings)
      expect(c.y - Ground.waterLevel(c.bed, c.width)).toBeGreaterThan(
        // The bed is baked to the centimetre
        UNDER_ROAD_CLEARANCE - 0.02,
      );
  });
});
