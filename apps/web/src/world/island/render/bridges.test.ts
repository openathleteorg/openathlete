import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';

import { type BakedRoads, decodeRelief } from '../baked';
import { placeOnRoute } from '../geo';
import { Ground } from '../ground';
import { placesOf } from '../island-data';
import { NODES } from '../plan';
import { ROAD_HALF_WIDTH, roadsFromBaked } from '../roads';
import { ROUTES, buildRoute } from '../routes';
import { roadSegments, sprintMarks } from '../segments';
import { findCrossings, streamsFromBaked } from '../streams';
import { junctionRing, planJunctions } from './road-mesh';
import { bridgeMeshes, offNode } from './structures';

function bakedIsland() {
  const base = new URL('../../../../public/world/island/', import.meta.url);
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
  return { roads, crossings, ground };
}

describe('the bridges', () => {
  const { roads, crossings, ground } = bakedIsland();
  let bridges: THREE.Mesh[] = [];
  beforeAll(async () => {
    bridges = (await bridgeMeshes(crossings, roads)).children as THREE.Mesh[];
  }, 30000);

  it(
    'carry their road on bends and slopes: the deck never leaves it',
    { timeout: 30000 },
    () => {
      expect(bridges.length).toBeGreaterThan(20);
      for (const mesh of bridges) {
        mesh.updateMatrixWorld();
        const position = mesh.geometry.getAttribute('position');
        const point = new THREE.Vector3();
        // Every third point: the subdivided decks have tens of thousands
        for (let i = 0; i < position.count; i += 3) {
          point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
          const { x, y, z } = point;
          const road = ground.nearestRoad(x, z);
          // The deck and the parapets (their outer faces 2.6 m past the
          // tarmac): near the road's level
          if (!road || Math.abs(y - road.height) > 1.2) continue;
          expect(road.distance).toBeLessThan(ROAD_HALF_WIDTH + 2.7);
          // Under the tarmac, never over it, where the road dips or crests
          if (road.distance < ROAD_HALF_WIDTH - 0.3)
            expect(y).toBeLessThan(road.height + 0.06);
        }
      }
    },
  );
});

describe('the sprint arches', () => {
  const { roads, ground } = bakedIsland();

  it('stand on the road, at both lines of every timed sprint', () => {
    const timed = roadSegments(roads, placesOf(roads));
    const byId = new Map(roads.map((road) => [road.edge.id, road]));
    const routes = ROUTES.map((route) => buildRoute(route, byId, timed));
    const arches = sprintMarks(roads, routes);
    const sprints = new Set(
      routes
        .flatMap((r) => r.segments.filter((s) => s.segment.kind === 'sprint'))
        .map((s) => s.segment.id),
    );
    expect(arches.length).toBeGreaterThanOrEqual(sprints.size);
    // Each route's sprint starts and ends under an arch
    for (const route of routes)
      for (const placed of route.segments) {
        if (placed.segment.kind !== 'sprint') continue;
        for (const d of [placed.startM, placed.endM]) {
          const [x, z] = placeOnRoute(route, d)!;
          const gap = Math.min(
            ...arches.map((a) => Math.hypot(a.x - x, a.z - z)),
          );
          expect(gap, `${route.id} ${placed.segment.id}`).toBeLessThan(31);
        }
      }
    for (const arch of arches) {
      const road = ground.nearestRoad(arch.x, arch.z);
      expect(road?.distance).toBeLessThan(0.5);
      expect(Math.abs(road!.height - arch.y)).toBeLessThan(0.2);
    }
  });
});

describe('the KOM and start arches', () => {
  const { roads, ground } = bakedIsland();
  const planned = planJunctions(roads).map(junctionRing);

  it('stand on their road, clear of every junction', () => {
    const places = NODES.filter(
      (node) => node.place === 'col' || node.place === 'harbour',
    ).map((node) =>
      offNode(
        roads,
        node.id,
        node.place === 'col' ? 34 : 40,
        node.place === 'col',
      ),
    );
    expect(places.length).toBeGreaterThanOrEqual(3);
    for (const at of places) {
      expect(at).not.toBeNull();
      const road = ground.nearestRoad(at!.x, at!.z);
      expect(road!.distance).toBeLessThan(0.5);
      // Neither leg (6 m either side) on a junction's surface
      for (const side of [-1, 1]) {
        const x = at!.x + at!.tz * 6 * side;
        const z = at!.z - at!.tx * 6 * side;
        for (const { ring } of planned) {
          let inside = false;
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
            if (
              ring[i].z > z !== ring[j].z > z &&
              x <
                ((ring[j].x - ring[i].x) * (z - ring[i].z)) /
                  (ring[j].z - ring[i].z) +
                  ring[i].x
            )
              inside = !inside;
          expect(inside).toBe(false);
        }
      }
    }
  });
});

describe('the junctions', () => {
  it(
    'keep the ground under their tarmac, however the arms slope',
    { timeout: 30000 },
    () => {
      const { roads, ground } = bakedIsland();
      const surfaces = planJunctions(roads).map(junctionRing);
      ground.addPaved(surfaces);
      for (const { ring, centre } of surfaces)
        // Along each fan triangle's middle, and at its outer corners
        ring.forEach((b, i) => {
          const c = ring[(i + 1) % ring.length];
          for (const [l1, l2] of [
            [0.34, 0.33],
            [0.1, 0.45],
            [0.02, 0.96],
          ]) {
            const l3 = 1 - l1 - l2;
            const x = centre.x * l1 + b.x * l2 + c.x * l3;
            const z = centre.z * l1 + b.z * l2 + c.z * l3;
            const y = centre.y * l1 + b.y * l2 + c.y * l3;
            // The tarmac is drawn 6 cm over the road's line
            expect(ground.height(x, z)).toBeLessThan(y + 0.06 - 0.05);
          }
        });
    },
  );
});
