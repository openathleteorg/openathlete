import {
  type KeptLeg,
  MAX_WAYPOINTS,
  type PlannedRouteDto,
  type RoutePlanDto,
  type RoutePoint,
  type RoutePosition,
} from '@openathlete/shared';

export type RouteShape = 'loop' | 'oneway';

export interface PlannerPoint {
  id: number;
  /** What the field shows: an address, a coordinate, or what was typed */
  label: string;
  /** Null until a place was chosen */
  at: RoutePosition | null;
  /** Where it lies on the route shown, when it does */
  routeIndex: number | null;
}

/** A point the route shown goes through */
interface TrackPoint {
  id: number;
  at: RoutePosition;
  /** Where on the route; between two of its points with a fraction */
  index: number;
  /** Put on the route as it was: without it the way is the same */
  marker: boolean;
}

export interface PlannerState {
  /** An existing route is changed: only the parts around moved points are new */
  edit: {
    track: TrackPoint[];
    /** Whether the route shown differs from the one opened */
    changed: boolean;
  } | null;
  shape: RouteShape;
  start: PlannerPoint;
  end: PlannerPoint;
  waypoints: PlannerPoint[];
  /** The id the next waypoint gets */
  nextId: number;
  plan: RoutePlanDto | null;
  /** Whether the plan leads through given points, not suggested loops */
  through: boolean;
  selected: number;
  /** The points changed since */
  stale: boolean;
}

export type PlannerAction =
  | { type: 'shape'; shape: RouteShape }
  | { type: 'type'; id: number; label: string }
  | { type: 'place'; id: number; at: RoutePosition; label?: string }
  | { type: 'snap'; id: number; from: RoutePosition; to: RoutePosition }
  | { type: 'add' }
  | { type: 'remove'; id: number }
  | { type: 'move'; id: number; by: 1 | -1 }
  | { type: 'insert'; at: RoutePosition; routeIndex: number }
  | { type: 'planned'; plan: RoutePlanDto; through: boolean }
  | { type: 'select'; index: number };

export const START_ID = 1;
export const END_ID = 2;

const emptyPoint = (id: number): PlannerPoint => ({
  id,
  label: '',
  at: null,
  routeIndex: null,
});

export const EMPTY_PLANNER: PlannerState = {
  edit: null,
  shape: 'loop',
  start: emptyPoint(START_ID),
  end: emptyPoint(END_ID),
  waypoints: [],
  nextId: END_ID + 1,
  plan: null,
  through: false,
  selected: 0,
  stale: false,
};

export const positionLabel = ([lat, lon]: RoutePosition) =>
  `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

/** "51.05, 13.73" typed in place of an address */
export function parsePosition(text: string): RoutePosition | null {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(
    text,
  );
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

/** Whether the route follows given points, or loops are suggested */
export const isFixed = ({ edit, shape, waypoints }: PlannerState) =>
  edit !== null || shape === 'oneway' || waypoints.length > 0;

/** Every point in order, the ones of the current shape only */
export const pointsOf = ({ shape, start, end, waypoints }: PlannerState) =>
  shape === 'loop' ? [start, ...waypoints] : [start, ...waypoints, end];

/** Every point in the order the way goes, a loop back to its start */
function stopsOf(state: PlannerState) {
  const points = pointsOf(state);
  if (state.shape === 'loop' && isFixed(state)) points.push(state.start);
  return points;
}

/** What to ask the planner for, or null while a point has no place yet */
export function positionsOf(state: PlannerState): RoutePosition[] | null {
  const points = stopsOf(state);
  const positions = points.flatMap(({ at }) => (at ? [at] : []));
  return positions.length === points.length ? positions : null;
}

/** Which point a click beside the route sets: the first one missing */
export function clickTarget({ shape, start, end, nextId }: PlannerState) {
  if (!start.at) return START_ID;
  if (shape === 'oneway' && !end.at) return END_ID;
  return nextId;
}

export const shownRoute = ({ plan, selected }: PlannerState) =>
  plan?.routes[selected] ?? null;

const EARTH = 6_371_000;
const RAD = Math.PI / 180;

/** Metres from the start of the route to each of its points */
export function routeDistances(points: RoutePoint[]): number[] {
  let total = 0;
  return points.map(([lat, lon], i) => {
    if (i) {
      const [lat0, lon0] = points[i - 1];
      const h =
        Math.sin(((lat - lat0) * RAD) / 2) ** 2 +
        Math.cos(lat0 * RAD) *
          Math.cos(lat * RAD) *
          Math.sin(((lon - lon0) * RAD) / 2) ** 2;
      total += 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
    }
    return total;
  });
}

type Pixel = { x: number; y: number };

/**
 * The spot of a line on screen nearest to a click, as a position between two
 * of its points; null when the click was too far off to mean the line.
 */
export function nearestOnLine(line: Pixel[], click: Pixel, tolerance: number) {
  let nearest: (Pixel & { index: number }) | null = null;
  let least = tolerance;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1];
    const dx = line[i].x - a.x;
    const dy = line[i].y - a.y;
    const along =
      ((click.x - a.x) * dx + (click.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.min(1, Math.max(0, along));
    const spot = { x: a.x + t * dx, y: a.y + t * dy };
    const gap = Math.hypot(click.x - spot.x, click.y - spot.y);
    if (gap < least) {
      least = gap;
      nearest = { ...spot, index: i - 1 + t };
    }
  }
  return nearest;
}

/** Metres between the ends of a route that still is a loop */
const LOOP_GAP = 50;

/** The planner with an existing route in it, as measured by the API */
export function openRoute(plan: RoutePlanDto): PlannerState {
  const { points } = plan.routes[0];
  const last = points.length - 1;
  const at = (index: number): RoutePosition => [
    points[index][0],
    points[index][1],
  ];
  const isLoop =
    (routeDistances([points[0], points[last]]).at(-1) ?? 0) <= LOOP_GAP;
  const point = (id: number, index: number): PlannerPoint => ({
    id,
    label: positionLabel(at(index)),
    at: at(index),
    routeIndex: index,
  });
  const start = point(START_ID, 0);
  return {
    ...EMPTY_PLANNER,
    shape: isLoop ? 'loop' : 'oneway',
    start,
    end: isLoop ? EMPTY_PLANNER.end : point(END_ID, last),
    plan,
    through: true,
    edit: {
      track: [
        { id: START_ID, at: at(0), index: 0, marker: false },
        {
          id: isLoop ? START_ID : END_ID,
          at: isLoop ? at(0) : at(last),
          index: last,
          marker: false,
        },
      ],
      changed: false,
    },
  };
}

type Range = [from: number, to: number];

const isAt = (point: PlannerPoint, { id, at }: TrackPoint) =>
  point.id === id && point.at?.[0] === at[0] && point.at[1] === at[1];

/** The part of the route shown that already leads from one point to the next */
function rangeBetween(
  track: TrackPoint[],
  from: PlannerPoint,
  to: PlannerPoint,
): Range | null {
  const first = track.findIndex((point) => isAt(from, point));
  if (first < 0) return null;
  for (const point of track.slice(first + 1)) {
    if (isAt(to, point)) return [track[first].index, point.index];
    if (!point.marker) return null;
  }
  return null;
}

/** What of the route shown stays between each two points; null is planned */
function rangesOf(state: PlannerState): (Range | null)[] {
  const stops = stopsOf(state);
  const track = state.edit?.track ?? [];
  return stops.slice(1).map((stop, i) => rangeBetween(track, stops[i], stop));
}

/** The spot at a position between two points of the route */
function pointAt(points: RoutePoint[], index: number): RoutePoint {
  const low = Math.floor(index);
  const a = points[low];
  const b = points[low + 1];
  const t = index - low;
  if (!t || !b) return a;
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] === null || b[2] === null ? null : a[2] + (b[2] - a[2]) * t,
  ];
}

function cut({ points, segments }: PlannedRouteDto, [from, to]: Range) {
  const low = Math.floor(from);
  const part = [
    pointAt(points, from),
    ...points.slice(low + 1, Math.ceil(to)),
    pointAt(points, to),
  ];
  const index = (old: number) =>
    old <= from ? 0 : old >= to ? part.length - 1 : old - low;
  return {
    points: part,
    segments: segments.flatMap(([a, b, group]): KeptLeg['segments'] =>
      index(a) < index(b) ? [[index(a), index(b), group]] : [],
    ),
  };
}

/** The parts of an opened route the planner has to leave as they are */
export function keptLegs(state: PlannerState): (KeptLeg | null)[] | undefined {
  const route = shownRoute(state);
  if (!state.edit || !route) return undefined;
  return rangesOf(state).map((range) => range && cut(route, range));
}

/** A loop without a point to go to: the way would end where it starts */
export const goesNowhere = (state: PlannerState) =>
  state.edit !== null &&
  state.shape === 'loop' &&
  !state.waypoints.length &&
  rangesOf(state)[0] === null;

/** Metres around a moved point that are planned anew: a tenth of the route */
const REACH = { share: 0.1, min: 200, max: 1000 };

/**
 * Holds the route in place some way before and after a point that is about to
 * move, so that the rest of it stays.
 */
function holdAround(state: PlannerState, id: number): PlannerState {
  const route = shownRoute(state);
  const tracked = state.edit?.track.find((point) => point.id === id);
  if (!state.edit || !route || !tracked) return state;
  // Typing in its field may have taken its place away
  const restored = updatePoint(state, id, { at: tracked.at });
  const metres = routeDistances(route.points);
  const at = (index: number) => {
    const low = Math.floor(index);
    return (
      metres[low] +
      (index - low) * ((metres[low + 1] ?? metres[low]) - metres[low])
    );
  };
  const reach = Math.min(
    REACH.max,
    Math.max(REACH.min, REACH.share * (metres.at(-1) ?? 0)),
  );
  const stops = stopsOf(restored);
  const holds = rangesOf(restored).flatMap((range, i) => {
    if (!range) return [];
    const [from, to] = [at(range[0]), at(range[1])];
    const both = stops[i].id === stops[i + 1].id;
    // Near enough: the next point holds it already
    if (!both && to - from <= 1.5 * reach) return [];
    const away = Math.min(reach, (to - from) / 3);
    return [
      ...(stops[i].id === id ? [from + away] : []),
      ...(stops[i + 1].id === id ? [to - away] : []),
    ];
  });
  return holds.reduce((held, goal) => {
    const high = metres.findIndex((value) => value >= goal);
    const index =
      high - (metres[high] - goal) / (metres[high] - metres[high - 1]);
    const [lat, lon] = pointAt(route.points, index);
    return insert(held, [lat, lon], index);
  }, restored);
}

/** A way around by a point beside the route, where it comes nearest */
function detour(
  state: PlannerState,
  at: RoutePosition,
  label: string,
): PlannerState {
  const route = shownRoute(state);
  if (!route) return state;
  // Degrees of longitude are shorter than those of latitude
  const scale = Math.cos(at[0] * RAD);
  const flat = ([lat, lon]: RoutePoint | RoutePosition) => ({
    x: lon * scale,
    y: lat,
  });
  const spot = nearestOnLine(route.points.map(flat), flat(at), Infinity);
  if (!spot) return state;
  const id = state.nextId;
  const inserted = insert(state, [spot.y, spot.x / scale], spot.index);
  if (inserted === state) return state;
  return updatePoint(holdAround(inserted, id), id, { at, label });
}

/** Where a suggested loop is held in shape once it is made of waypoints */
const ANCHORS = [0.25, 0.5, 0.75];
/** An anchor closer to the new point than this part of the loop is left out */
const ANCHOR_GAP = 0.12;

/**
 * The points that keep a loop's shape around a new one. With the new point
 * alone the route would only run there and back.
 */
function loopAnchors(route: PlannedRouteDto, routeIndex: number) {
  const at = routeDistances(route.points);
  const total = at.at(-1) ?? 0;
  const low = Math.floor(routeIndex);
  const here =
    at[low] + (routeIndex - low) * ((at[low + 1] ?? at[low]) - at[low]);
  return ANCHORS.flatMap((share) => {
    const index = at.findIndex((metres) => metres >= share * total);
    if (Math.abs(at[index] - here) <= ANCHOR_GAP * total) return [];
    const [lat, lon] = route.points[index];
    return [{ at: [lat, lon] as RoutePosition, routeIndex: index }];
  });
}

/** Whether a click on the route first turns the loop into waypoints */
export const convertsLoop = ({ plan, through, waypoints }: PlannerState) =>
  plan !== null &&
  !through &&
  !waypoints.some(({ routeIndex }) => routeIndex !== null);

function insert(
  state: PlannerState,
  at: RoutePosition,
  routeIndex: number,
): PlannerState {
  const route = shownRoute(state);
  if (!state.plan || !route) return state;
  const converts = convertsLoop(state);
  const added = [
    { at, routeIndex },
    ...(converts ? loopAnchors(route, routeIndex) : []),
  ]
    .sort((a, b) => a.routeIndex - b.routeIndex)
    .map((point, i) => ({
      ...point,
      id: state.nextId + i,
      label: positionLabel(point.at),
    }));
  const { waypoints, edit } = state;
  if (waypoints.length + added.length > MAX_WAYPOINTS) return state;

  let position = 0;
  if (!converts) {
    position = waypoints.findIndex(
      (point) => point.routeIndex !== null && point.routeIndex > routeIndex,
    );
    if (position < 0)
      position =
        waypoints.map((point) => point.routeIndex !== null).lastIndexOf(true) +
        1;
  }
  return {
    ...state,
    edit: edit && {
      ...edit,
      track: [
        ...edit.track,
        ...added.map(({ id, at, routeIndex: index }) => ({
          id,
          at,
          index,
          marker: true,
        })),
      ].sort(
        (a, b) =>
          a.index - b.index ||
          // Clicked right on an end: after the start, before the finish
          (a.index ? -1 : 1) * (Number(a.marker) - Number(b.marker)),
      ),
    },
    waypoints: [
      ...waypoints.slice(0, position),
      ...added,
      ...waypoints.slice(position),
    ],
    nextId: state.nextId + added.length,
    // The positions are about the loop clicked on only
    plan: { ...state.plan, routes: [route] },
    selected: 0,
    stale: true,
  };
}

function updatePoint(
  state: PlannerState,
  id: number,
  change: Partial<PlannerPoint>,
): PlannerState {
  const update = (point: PlannerPoint) =>
    point.id === id ? { ...point, ...change } : point;
  return {
    ...state,
    start: update(state.start),
    end: update(state.end),
    waypoints: state.waypoints.map(update),
    stale: true,
  };
}

function addWaypoint(
  state: PlannerState,
  change: Partial<PlannerPoint>,
): PlannerState {
  if (state.waypoints.length >= MAX_WAYPOINTS) return state;
  return {
    ...state,
    waypoints: [...state.waypoints, { ...emptyPoint(state.nextId), ...change }],
    nextId: state.nextId + 1,
    stale: true,
  };
}

export function plannerReducer(
  state: PlannerState,
  action: PlannerAction,
): PlannerState {
  const next = reduce(state, action);
  // A point put on an opened route, or taken off it again, changes nothing yet
  return next.edit && next !== state
    ? { ...next, stale: rangesOf(next).includes(null) }
    : next;
}

function reduce(state: PlannerState, action: PlannerAction): PlannerState {
  switch (action.type) {
    case 'shape':
      return action.shape === state.shape
        ? state
        : { ...state, shape: action.shape, stale: true };
    case 'type':
      return updatePoint(state, action.id, {
        label: action.label,
        at: parsePosition(action.label),
      });
    case 'place': {
      const change = {
        at: action.at,
        label: action.label ?? positionLabel(action.at),
      };
      if (action.id === state.nextId)
        return state.edit
          ? detour(state, change.at, change.label)
          : addWaypoint(state, change);
      return updatePoint(holdAround(state, action.id), action.id, change);
    }
    case 'snap': {
      // Moved again, or already planned with, while the answer was on its way
      const point = [state.start, state.end, ...state.waypoints].find(
        ({ id }) => id === action.id,
      );
      if (point?.at !== action.from || (state.plan && !state.stale))
        return state;
      return updatePoint(state, action.id, {
        at: action.to,
        label: positionLabel(action.to),
      });
    }
    case 'add':
      return addWaypoint(state, {});
    case 'remove':
      return {
        ...state,
        waypoints: state.waypoints.filter(({ id }) => id !== action.id),
        stale: true,
      };
    case 'move': {
      const from = state.waypoints.findIndex(({ id }) => id === action.id);
      const to = from + action.by;
      if (from < 0 || to < 0 || to >= state.waypoints.length) return state;
      const waypoints = [...state.waypoints];
      [waypoints[from], waypoints[to]] = [waypoints[to], waypoints[from]];
      return { ...state, waypoints, stale: true };
    }
    case 'insert':
      return insert(state, action.at, action.routeIndex);
    case 'planned': {
      const { plan, through } = action;
      const indexes = plan.routes[0]?.waypoints ?? [];
      return {
        ...state,
        plan,
        through,
        selected: 0,
        stale: false,
        edit: state.edit && {
          track: stopsOf(state).flatMap((point, i) =>
            point.at
              ? {
                  id: point.id,
                  at: point.at,
                  index: indexes[i] ?? 0,
                  marker: state.edit!.track.some(
                    (old) => old.marker && isAt(point, old),
                  ),
                }
              : [],
          ),
          changed: state.edit.changed || rangesOf(state).includes(null),
        },
        waypoints: state.waypoints.map((point, i) => ({
          ...point,
          routeIndex: through ? (indexes[i + 1] ?? null) : null,
        })),
      };
    }
    case 'select':
      return { ...state, selected: action.index };
  }
}
