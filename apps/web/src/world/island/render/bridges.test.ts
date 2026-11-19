import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { type BakedRoads, decodeRelief } from '../baked';
import { Ground } from '../ground';
import { ROAD_HALF_WIDTH, roadsFromBaked } from '../roads';
import { findCrossings, streamsFromBaked } from '../streams';
import { bridgeMeshes, sprintArches } from './structures';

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
  const bridges = bridgeMeshes(crossings, roads).children as THREE.Mesh[];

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

  it('stand on the road, at the end of level straights', () => {
    const arches = sprintArches(roads);
    expect(arches.length).toBeGreaterThanOrEqual(3);
    for (const arch of arches) {
      const road = ground.nearestRoad(arch.x, arch.z);
      expect(road?.distance).toBeLessThan(0.5);
      expect(Math.abs(road!.height - arch.y)).toBeLessThan(0.2);
    }
  });
});
