import { fbm, noise2d, rng } from './random';
import { ROAD_HALF_WIDTH, type Terrain, heightAt } from './terrain';
import type { RoadIndex } from './terrain';

export type PropKind = 'pine' | 'broadleaf' | 'rock';

export interface Prop {
  kind: PropKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  rotation: number;
  /** 0 to 1: shade within the kind's palette */
  tint: number;
}

const strip = ({
  priority: _priority,
  ...prop
}: Prop & { priority: number }): Prop => prop;

/** At most this many props, to bound the instanced draw */
const MAX_PROPS = 9000;

/**
 * Trees in forests and rocks on slopes, on a jittered grid: never on the
 * road or its verges, never in water, pines higher up and broadleaves
 * lower down.
 */
export function placeScenery(
  terrain: Terrain,
  index: RoadIndex,
  seed: number,
): Prop[] {
  const random = rng(seed + 7);
  const forest = noise2d(seed + 3);
  const props: (Prop & { priority: number })[] = [];
  const spacing = 11;
  const half = terrain.size / 2;
  const range = terrain.maxHeight - terrain.waterLevel || 1;
  for (let z = -half + spacing; z < half - spacing; z += spacing)
    for (let x = -half + spacing; x < half - spacing; x += spacing) {
      const px = x + (random() - 0.5) * spacing;
      const pz = z + (random() - 0.5) * spacing;
      const roll = random();
      const road = index.nearest(px, pz).distance;
      if (road < ROAD_HALF_WIDTH + 4) continue;
      const y = heightAt(terrain, px, pz);
      if (y < terrain.waterLevel + 1.5) continue;
      const slope =
        Math.abs(
          heightAt(terrain, px + 4, pz) - heightAt(terrain, px - 4, pz),
        ) /
          8 +
        Math.abs(
          heightAt(terrain, px, pz + 4) - heightAt(terrain, px, pz - 4),
        ) /
          8;
      const altitude = (y - terrain.waterLevel) / range;
      const density = fbm(forest, px / 380, pz / 380, 3);
      const scale = 0.75 + random() * 0.6;
      const rotation = random() * Math.PI * 2;
      const tint = random();
      const priority = random() * (1 + road / 300);
      if (slope > 0.55 || altitude > 0.8) {
        if (roll < 0.06)
          props.push({
            kind: 'rock',
            x: px,
            y,
            z: pz,
            scale: scale * 1.6,
            rotation,
            tint,
            priority,
          });
        continue;
      }
      // Forests where the noise is high, scattered trees elsewhere
      const chance = density > 0.08 ? 0.75 : density > -0.1 ? 0.12 : 0.02;
      if (roll < chance) {
        const kind: PropKind =
          altitude > 0.35 || random() < altitude * 1.4 ? 'pine' : 'broadleaf';
        props.push({ kind, x: px, y, z: pz, scale, rotation, tint, priority });
      } else if (roll > 0.995) {
        props.push({
          kind: 'rock',
          x: px,
          y,
          z: pz,
          scale,
          rotation,
          tint,
          priority,
        });
      }
    }
  if (props.length <= MAX_PROPS) return props.map(strip);
  // Too many: keep the ones near the road first, thin the far forests
  return props
    .sort((a, b) => a.priority - b.priority)
    .slice(0, MAX_PROPS)
    .map(strip);
}
