import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  WORLD_ROUTE_LENGTHS,
  WORLD_SEGMENTS,
  WORLD_SEGMENT_VERSIONS,
  type WorldSegmentVersion,
} from '@openathlete/shared';

import type { BakedRoads } from './baked';
import { islandCatalogue } from './catalogue';

const baked = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../../../public/world/island/roads.json', import.meta.url),
    ),
    'utf8',
  ),
) as BakedRoads;

describe("the server's catalogue of the island", () => {
  it('is the baked island: run scripts/world-catalogue.ts after a bake', () => {
    const catalogue = islandCatalogue(baked, WORLD_SEGMENT_VERSIONS);
    expect(WORLD_ROUTE_LENGTHS).toEqual(catalogue.routes);
    expect(WORLD_SEGMENTS).toEqual(catalogue.segments);
    expect(WORLD_SEGMENT_VERSIONS).toEqual(catalogue.versions);
  });

  it('gives a segment that moved a new version, and leaves the others', () => {
    const [moved, kept] = Object.keys(WORLD_SEGMENT_VERSIONS);
    const [version, x0, z0, ...rest] = WORLD_SEGMENT_VERSIONS[moved];
    // As if the last bake had this segment 40 m away, and that one 10 m
    const before: Record<string, WorldSegmentVersion> = {
      ...WORLD_SEGMENT_VERSIONS,
      [moved]: [version, x0 + 40, z0, ...rest],
      [kept]: WORLD_SEGMENT_VERSIONS[kept].map((value, index) =>
        index === 1 ? value + 10 : value,
      ) as WorldSegmentVersion,
    };
    const { versions, segments } = islandCatalogue(baked, before);
    expect(versions[moved][0]).toBe(version + 1);
    expect(versions[moved][1]).toBe(x0);
    expect(versions[kept]).toEqual(before[kept]);
    // Its times start again: the old id is no longer one the server knows
    expect(segments[`${moved}:v${version + 1}`]).toBeDefined();
    expect(segments[moved]).toBeUndefined();
  });

  it('keeps a segment that is gone, to version it if it comes back', () => {
    const gone: WorldSegmentVersion = [3, 0, 0, 300, 0, 300, 0];
    const { versions, segments } = islandCatalogue(baked, {
      ...WORLD_SEGMENT_VERSIONS,
      'sprint:no-such-road:f:0': gone,
    });
    expect(versions['sprint:no-such-road:f:0']).toEqual(gone);
    expect(Object.keys(segments).some((id) => id.includes('no-such'))).toBe(
      false,
    );
  });
});
