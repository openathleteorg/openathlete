import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { WORLD_SEGMENT_ID } from '@openathlete/shared';

import { type BakedRoads } from './baked';
import { placesOf } from './island-data';
import { roadsFromBaked } from './roads';
import { ROUTES, buildRoute } from './routes';
import {
  SPRINT_CLEAR_OF_JUNCTION,
  roadSegments,
  sprintMarks,
} from './segments';

function roads() {
  const base = new URL('../../../public/world/island/', import.meta.url);
  const json = JSON.parse(
    readFileSync(fileURLToPath(new URL('roads.json', base)), 'utf8'),
  ) as BakedRoads;
  return roadsFromBaked(json.roads);
}

function island() {
  const base = new URL('../../../public/world/island/', import.meta.url);
  const json = JSON.parse(
    readFileSync(fileURLToPath(new URL('roads.json', base)), 'utf8'),
  ) as BakedRoads;
  const roads = roadsFromBaked(json.roads);
  const byId = new Map(roads.map((r) => [r.edge.id, r]));
  const timed = roadSegments(roads, placesOf(roads));
  return ROUTES.map((definition) => buildRoute(definition, byId, timed));
}

describe("the island's segments", () => {
  const routes = island();
  const all = routes.flatMap((route) => route.segments);

  it('are keyed for the leaderboards, the same on every route', () => {
    for (const { segment } of all) expect(segment.id).toMatch(WORLD_SEGMENT_ID);
    const byId = new Map(all.map((s) => [s.segment.id, s.segment]));
    for (const { segment } of all)
      expect(byId.get(segment.id)).toEqual(segment);
  });

  it('climb at 3 % and more, and are flat and short when sprints', () => {
    for (const { segment, startM, endM } of all) {
      expect(endM - startM).toBeCloseTo(segment.lengthM, 0);
      if (segment.kind === 'climb') {
        expect(segment.gainM).toBeGreaterThanOrEqual(40);
        expect(segment.grade).toBeGreaterThanOrEqual(0.03);
      } else {
        expect(segment.lengthM).toBe(300);
        expect(Math.abs(segment.gainM)).toBeLessThanOrEqual(5);
      }
    }
  });

  it('give every route its sprints, none at its start, well apart', () => {
    for (const route of routes) {
      const sprints = route.segments.filter((s) => s.segment.kind === 'sprint');
      expect(sprints.length, route.definition.id).toBeGreaterThanOrEqual(1);
      for (const [i, sprint] of sprints.entries()) {
        expect(sprint.startM).toBeGreaterThanOrEqual(2500);
        if (i > 0)
          expect(sprint.startM - sprints[i - 1].endM).toBeGreaterThanOrEqual(
            1500,
          );
      }
      // One sprint to a name: two "Port-Azur sprints" would read as one
      const names = new Map<string, string>();
      for (const { segment } of sprints) {
        expect(
          names.get(segment.place) ?? segment.id,
          route.definition.id,
        ).toBe(segment.id);
        names.set(segment.place, segment.id);
      }
    }
  });

  it('race up the cols to their tops, named after them', () => {
    const summits = new Set(
      all.filter((s) => s.segment.summit).map((s) => s.segment.place),
    );
    for (const col of ['Col du Pic', "Col de l'Ouest", "Col de l'Est"])
      expect(summits).toContain(col);
    const pic = routes.find((r) => r.definition.id === 'col-pic')!;
    expect(
      pic.segments.some((s) => s.segment.summit && s.segment.gainM > 250),
    ).toBe(true);
  });

  it('never stand an arch at a junction', () => {
    const all = roads();
    const marks = sprintMarks(all, routes);
    expect(marks.length).toBeGreaterThan(4);
    for (const mark of marks) {
      // Roads within reach of the arch: only the one it stands on
      const reach = SPRINT_CLEAR_OF_JUNCTION - 15;
      const close = all.filter((road) =>
        Array.from(road.xs).some(
          (x, i) => Math.hypot(x - mark.x, road.zs[i] - mark.z) < reach,
        ),
      );
      expect(close).toHaveLength(1);
      const [road] = close;
      const last = road.xs.length - 1;
      for (const end of [0, last])
        expect(
          Math.hypot(road.xs[end] - mark.x, road.zs[end] - mark.z),
        ).toBeGreaterThanOrEqual(reach);
    }
  });
});
