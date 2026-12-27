import { describe, expect, it } from 'vitest';

import {
  type PlannedRouteDto,
  type RoutePlanDto,
  type RoutePoint,
  type RoutePosition,
} from '@openathlete/shared';

import {
  EMPTY_PLANNER,
  END_ID,
  type PlannerAction,
  type PlannerState,
  START_ID,
  clickTarget,
  convertsLoop,
  goesNowhere,
  keptLegs,
  nearestOnLine,
  openRoute,
  parsePosition,
  plannerReducer,
  positionsOf,
} from './planner-state';

const run = (...actions: PlannerAction[]) =>
  actions.reduce(plannerReducer, EMPTY_PLANNER);
const place = (id: number, at: RoutePosition): PlannerAction => ({
  type: 'place',
  id,
  at,
});

/** Eleven points, evenly spaced along the equator */
const points = Array.from({ length: 11 }, (_, i): RoutePoint => [
  0,
  i / 100,
  0,
]);
const plan = (waypoints: number[] = []): RoutePlanDto => ({
  routes: [
    { points, waypoints } as PlannedRouteDto,
    { points, waypoints } as PlannedRouteDto,
  ],
  compared: 2,
  limited: null,
  nextSeed: 3,
});

describe('the route planner', () => {
  it('reads coordinates typed in place of an address', () => {
    expect(parsePosition('51.05, 13.73')).toEqual([51.05, 13.73]);
    expect(parsePosition('99, 13')).toBeNull();
    expect(parsePosition('Main Street 5, 01067')).toBeNull();
  });

  it('sets the start, then the finish, then waypoints by clicks', () => {
    let state = run({ type: 'shape', shape: 'oneway' });
    expect(clickTarget(state)).toBe(START_ID);
    state = plannerReducer(state, place(START_ID, [1, 1]));
    expect(clickTarget(state)).toBe(END_ID);
    expect(positionsOf(state)).toBeNull();
    state = plannerReducer(state, place(END_ID, [3, 3]));
    state = plannerReducer(state, place(clickTarget(state), [2, 2]));
    expect(positionsOf(state)).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
  });

  it('leads a loop with waypoints back to its start', () => {
    expect(positionsOf(run(place(START_ID, [1, 1])))).toEqual([[1, 1]]);
    expect(positionsOf(run(place(START_ID, [1, 1]), place(3, [2, 2])))).toEqual(
      [
        [1, 1],
        [2, 2],
        [1, 1],
      ],
    );
  });

  it('ignores an answer about a place the point has left', () => {
    const from: RoutePosition = [1, 1];
    const snap: PlannerAction = {
      type: 'snap',
      id: START_ID,
      from,
      to: [1, 1.1],
    };
    expect(run(place(START_ID, from), snap).start.at).toEqual([1, 1.1]);
    expect(
      run(place(START_ID, from), place(START_ID, [5, 5]), snap).start.at,
    ).toEqual([5, 5]);
  });

  it('keeps the shape of a suggested loop when a point is inserted', () => {
    const suggested = run(place(START_ID, [0, 0]), {
      type: 'planned',
      plan: plan(),
      through: false,
    });
    expect(convertsLoop(suggested)).toBe(true);
    const state = plannerReducer(suggested, {
      type: 'insert',
      at: [0, 0.05],
      routeIndex: 5,
    });
    // The anchor at half of the loop is where the click was
    expect(state.waypoints.map(({ routeIndex }) => routeIndex)).toEqual([
      3, 5, 8,
    ]);
    expect(state.plan?.routes).toHaveLength(1);
    expect(state.stale).toBe(true);
    expect(convertsLoop(state)).toBe(false);
  });

  it('inserts between the waypoints the click was between', () => {
    const state = run(
      place(START_ID, [0, 0]),
      place(3, [0, 0.02]),
      place(4, [0, 0.08]),
      { type: 'planned', plan: plan([0, 2, 8, 10]), through: true },
      { type: 'insert', at: [0, 0.05], routeIndex: 5 },
    );
    expect(state.waypoints.map(({ id }) => id)).toEqual([3, 5, 4]);
  });

  it('allows no more than twenty waypoints', () => {
    const state = run(
      ...Array.from({ length: 25 }, (): PlannerAction => ({ type: 'add' })),
    );
    expect(state.waypoints).toHaveLength(20);
  });

  it('takes a click near the line as one on it', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    expect(nearestOnLine(line, { x: 25, y: 5 }, 12)).toEqual({
      x: 25,
      y: 0,
      index: 0.25,
    });
    expect(nearestOnLine(line, { x: 25, y: 20 }, 12)).toBeNull();
  });
});

describe('changing a route', () => {
  const open = (route: RoutePoint[], segments: PlannedRouteDto['segments']) =>
    openRoute({
      routes: [
        {
          points: route,
          segments,
          waypoints: [0, route.length - 1],
        } as unknown as PlannedRouteDto,
      ],
      compared: 1,
      limited: null,
      nextSeed: 0,
    });
  /** About 11 km from west to east, half of it paved */
  const line = open(points, [
    [0, 5, 'paved'],
    [5, 10, 'nature'],
  ]);
  /** A square of about 4.4 km */
  const square = open(
    [
      [0, 0, 1],
      [0, 0.01, 2],
      [0.01, 0.01, 3],
      [0.01, 0, 4],
      [0, 0, 1],
    ],
    [],
  );
  const after = (state: PlannerState, ...actions: PlannerAction[]) =>
    actions.reduce(plannerReducer, state);
  /** Which parts stay: from and to in degrees of longitude */
  const kept = (state: PlannerState) =>
    keptLegs(state)?.map(
      (leg) =>
        leg &&
        [leg.points[0], leg.points.at(-1)!].map(([, lon]) => +lon.toFixed(3)),
    );

  it('opens a way from A to B and a loop, all of it kept', () => {
    expect(line.shape).toBe('oneway');
    expect(kept(line)).toEqual([[0, 0.1]]);
    expect(square.shape).toBe('loop');
    expect(positionsOf(square)).toEqual([
      [0, 0],
      [0, 0],
    ]);
    expect(keptLegs(square)?.[0]?.points).toHaveLength(5);
  });

  it('plans anew only what is around a moved point', () => {
    const put = after(line, {
      type: 'insert',
      at: [0, 0.055],
      routeIndex: 5.5,
    });
    // On the way already: nothing to plan, and nothing lost
    expect(put.stale).toBe(false);
    expect(kept(put)).toEqual([
      [0, 0.055],
      [0.055, 0.1],
    ]);
    expect(keptLegs(put)?.map((leg) => leg?.segments)).toEqual([
      [
        [0, 5, 'paved'],
        [5, 6, 'nature'],
      ],
      [[0, 5, 'nature']],
    ]);

    const moved = after(put, place(3, [0.01, 0.055]));
    expect(moved.stale).toBe(true);
    // Held a kilometre before and after
    expect(kept(moved)).toEqual([[0, 0.046], null, null, [0.064, 0.1]]);
    // Moved on, it needs no more of them
    expect(after(moved, place(3, [0.02, 0.05])).waypoints).toHaveLength(3);
  });

  it('goes a way around by a point beside the route', () => {
    const state = after(line, place(clickTarget(line), [0.01, 0.03]));
    expect(positionsOf(state)?.[2]).toEqual([0.01, 0.03]);
    expect(kept(state)).toEqual([[0, 0.021], null, null, [0.039, 0.1]]);
    // Taken off again, the route is what it was
    const undone = after(state, { type: 'remove', id: 3 });
    expect(undone.stale).toBe(false);
    expect(undone.edit?.changed).toBe(false);
  });

  it('moves the start of a loop, which is its end too', () => {
    const state = after(square, place(START_ID, [-0.001, -0.001]));
    expect(state.waypoints).toHaveLength(2);
    expect(keptLegs(state)?.map((leg) => leg !== null)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('goes on from the changed route', () => {
    const asked = after(line, place(clickTarget(line), [0.01, 0.03]));
    const planned = after(asked, {
      type: 'planned',
      plan: {
        routes: [
          {
            points,
            segments: [],
            waypoints: [0, 2, 3, 4, 10],
          } as unknown as PlannedRouteDto,
        ],
        compared: 1,
        limited: null,
        nextSeed: 0,
      },
      through: true,
    });
    expect(planned.stale).toBe(false);
    expect(planned.edit?.changed).toBe(true);
    expect(kept(planned)).toEqual([
      [0, 0.02],
      [0.02, 0.03],
      [0.03, 0.04],
      [0.04, 0.1],
    ]);
    // Without the point that made the way around, it is planned again
    expect(kept(after(planned, { type: 'remove', id: 3 }))).toEqual([
      [0, 0.02],
      null,
      [0.04, 0.1],
    ]);
  });

  it('does not ask for a loop to nowhere', () => {
    const moved = after(square, place(START_ID, [-0.001, -0.001]));
    expect(goesNowhere(moved)).toBe(false);
    expect(
      goesNowhere(
        after(
          moved,
          ...moved.waypoints.map(({ id }): PlannerAction => ({
            type: 'remove',
            id,
          })),
        ),
      ),
    ).toBe(true);
  });
});
