import { rng } from '../scene/random';
import type { Ground } from './ground';
import { NODES, type PlanNode } from './plan';
import type { RoadSegment } from './roads';

/**
 * Where the island's buildings stand: the harbour town and the villages,
 * houses lining their roads and facing them, a second row behind. Pure and
 * seeded: the scatter keeps trees out of these places, the renderer builds
 * them.
 */

export interface HousePlacement {
  x: number;
  y: number;
  z: number;
  /** Turn so the front faces the road, rad */
  rotation: number;
  /** Which of the generated houses */
  variant: number;
}

/** How far a place's houses reach from its centre, m */
export const PLACE_RADIUS: Record<NonNullable<PlanNode['place']>, number> = {
  harbour: 420,
  village: 170,
  col: 0,
  lighthouse: 0,
};

export const HOUSE_VARIANTS = 14;

export function placesWithHouses() {
  return NODES.filter((node) => node.place && PLACE_RADIUS[node.place] > 0);
}

export function placeHouses(
  ground: Ground,
  roads: RoadSegment[],
  seed: number,
): HousePlacement[] {
  const random = rng(seed + 31);
  const houses: HousePlacement[] = [];
  const taken = (x: number, z: number, gap: number) =>
    houses.some((h) => Math.hypot(h.x - x, h.z - z) < gap);
  for (const place of placesWithHouses()) {
    const radius = PLACE_RADIUS[place.place!];
    for (const road of roads) {
      for (let k = 0; k < road.xs.length; k += 3) {
        const d = Math.hypot(
          road.xs[k] - place.at[0],
          road.zs[k] - place.at[1],
        );
        // Denser at the heart, thinning out
        if (d > radius || random() > 1.15 - d / radius) continue;
        const a = Math.max(0, k - 2);
        const b = Math.min(road.xs.length - 1, k + 2);
        const tx = road.xs[b] - road.xs[a];
        const tz = road.zs[b] - road.zs[a];
        const length = Math.hypot(tx, tz) || 1;
        for (const side of [1, -1]) {
          for (const row of [0, 1]) {
            if (row === 1 && random() > 0.55) continue;
            const offset = 13.5 + row * 16 + random() * 3;
            const nx = (-tz / length) * side;
            const nz = (tx / length) * side;
            const x = road.xs[k] + nx * offset;
            const z = road.zs[k] + nz * offset;
            // The whole footprint clear of every road, not just its middle
            const tx1 = tx / length;
            const tz1 = tz / length;
            const clear = [
              [0, 0],
              [7, 5],
              [-7, 5],
              [7, -5],
              [-7, -5],
            ].every(
              ([along, out]) =>
                ground.roadDistance(
                  x + tx1 * along + nx * out,
                  z + tz1 * along + nz * out,
                ) >= (along || out ? 6 : 11),
            );
            if (!clear) continue;
            if (ground.slope(x, z) > 0.3) continue;
            const y = ground.height(x, z);
            if (y < 2.2) continue;
            if (taken(x, z, 11 + random() * 3)) continue;
            houses.push({
              x,
              y,
              z,
              // The front (+z of the model) towards the road; one in three
              // turns its gable to the street instead
              rotation:
                Math.atan2(-nx, -nz) + (random() < 0.33 ? Math.PI / 2 : 0),
              variant: Math.floor(random() * HOUSE_VARIANTS),
            });
          }
        }
      }
    }
  }
  return houses;
}
