import { type RoutePoint, planRouteDtoSchema } from '@openathlete/shared';

import {
  descentOf,
  rankLoops,
  readRoute,
  steepestGrade,
} from './planned-route';

/** About 111 m of latitude */
const STEP = 0.001;
const wanted = (more: object = {}) =>
  planRouteDtoSchema.parse({ points: [[51, 13]], distance: 1000, ...more });
const feature = (
  altitudes: (number | undefined)[],
  surface: [number, number, number][] = [],
) => ({
  geometry: {
    coordinates: altitudes.map((altitude, i) => [
      13,
      51 + i * STEP,
      ...(altitude === undefined ? [] : [altitude]),
    ]),
  },
  properties: { way_points: [0], extras: { surface: { values: surface } } },
});

describe('a planned route', () => {
  it('is read with latitude first, and its surfaces in groups', () => {
    const { route } = readRoute(
      feature(
        [100, 100, 100, 100, 100],
        [
          [0, 1, 1],
          [1, 2, 3],
          [2, 4, 11],
        ],
      ),
      wanted({ surfaces: ['nature'] }),
    );
    expect(route.points[0]).toEqual([51, 13, 100]);
    expect(route.distance).toBeCloseTo(445, -1);
    expect(route.segments).toEqual([
      [0, 2, 'paved'],
      [2, 4, 'nature'],
    ]);
    expect(route.preferredShare).toBeCloseTo(50, 0);
  });

  it('measures the steepest climb over 100 m, not over one jump', () => {
    const climbing: RoutePoint[] = [
      [51, 13, 0],
      [51 + STEP, 13, 11.1],
      [51 + 2 * STEP, 13, 11.1],
    ];
    expect(steepestGrade(climbing)).toBeCloseTo(10, 0);
    const jump: RoutePoint[] = [
      [51, 13, 0],
      [51 + STEP / 100, 13, 2],
      [51 + 2 * STEP, 13, 2],
    ];
    expect(steepestGrade(jump)).toBeLessThan(2.1);
  });

  it('goes down what it goes up, less the difference of its ends', () => {
    const points: RoutePoint[] = [
      [51, 13, 100],
      [51.001, 13, 130],
      [51.002, 13, 110],
    ];
    expect(descentOf(points, 30)).toBe(20);
    expect(descentOf(points, null)).toBeNull();
    expect(descentOf([...points, [51.003, 13, null]], 30)).toBeNull();
  });

  it('says where it misses the wishes, and when it cannot tell', () => {
    const hilly = readRoute(
      feature([100, 100, 100, 100]),
      wanted({ terrain: 'hilly' }),
    );
    expect(hilly.route.mismatches).toEqual([
      expect.objectContaining({ kind: 'ascent_low', value: 0 }),
    ]);
    const unknown = readRoute(
      feature([100, undefined, 100]),
      wanted({ maxGrade: 5 }),
    );
    expect(unknown.route).toMatchObject({ ascent: null, grade: null });
    expect(unknown.route.mismatches[0].kind).toBe('grade_unknown');
  });

  it('ranks what matches before what is only close in length', () => {
    const wishes = wanted({ maxGrade: 5 });
    const steep = readRoute(
      feature([0, 0, 0, 0, 50, 50, 50, 50, 50, 50]),
      wishes,
    );
    const flat = readRoute(feature(Array(9).fill(100)), wishes);
    expect(rankLoops([steep, flat], wishes)[0]).toBe(flat.route);
  });
});
