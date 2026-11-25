import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { WORLD_ROUTE_LENGTHS, WORLD_SEGMENTS } from '@openathlete/shared';

import type { BakedRoads } from './baked';
import { islandCatalogue } from './catalogue';

describe("the server's catalogue of the island", () => {
  it('is the baked island: run scripts/world-catalogue.ts after a bake', () => {
    const baked = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL('../../../public/world/island/roads.json', import.meta.url),
        ),
        'utf8',
      ),
    ) as BakedRoads;
    const catalogue = islandCatalogue(baked);
    expect(WORLD_ROUTE_LENGTHS).toEqual(catalogue.routes);
    expect(WORLD_SEGMENTS).toEqual(catalogue.segments);
  });
});
