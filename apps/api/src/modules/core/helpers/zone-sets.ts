import { SportType, TrainingZoneType } from '@openathlete/database';

const ALL_SPORTS = Object.values(SportType);

export type StoredZone = {
  trainingZoneId: number;
  index: number;
  values: { sports: SportType[] }[];
};

export type ZoneRange = { min: number; max: number };

/** Above what any athlete reaches: bpm, watts, minutes per km */
const ZONE_LIMIT: Record<TrainingZoneType, number> = {
  HEARTRATE: 300,
  POWER: 3000,
  PACE: 60,
};

/** A row's sports: no sports means every sport, as the web editor reads it */
export const zoneSports = (zone: Pick<StoredZone, 'values'>): SportType[] => {
  if (
    !zone.values.length ||
    zone.values.some((value) => !value.sports.length)
  ) {
    return ALL_SPORTS;
  }
  return [...new Set(zone.values.flatMap((value) => value.sports))];
};

const setKey = (sports: SportType[]) => [...new Set(sports)].sort().join();

/**
 * Rows with the same sports are one set of zones, in index order. Sets come
 * in the order of their first row.
 */
export function groupZoneSets<Z extends StoredZone>(
  zones: Z[],
): { sports: SportType[]; zones: Z[] }[] {
  const sets = new Map<string, { sports: SportType[]; zones: Z[] }>();
  const ordered = [...zones].sort(
    (a, b) => a.index - b.index || a.trainingZoneId - b.trainingZoneId,
  );
  for (const zone of ordered) {
    const sports = zoneSports(zone);
    const key = setKey(sports);
    const set = sets.get(key) ?? { sports, zones: [] };
    set.zones.push(zone);
    sets.set(key, set);
  }
  return [...sets.values()];
}

/**
 * Why zones cannot make a set, or null: 1 to 10 ranges, each with its min
 * below its max and under the limit of its type, in order from the easiest
 * and without overlapping. Paces go from slow to fast, so their numbers go
 * down.
 */
export function zoneSetError(
  type: TrainingZoneType,
  ranges: ZoneRange[],
): string | null {
  if (ranges.length < 1 || ranges.length > 10) {
    return 'A set has 1 to 10 zones.';
  }
  for (const [position, range] of ranges.entries()) {
    if (![range.min, range.max].every(Number.isFinite) || range.min < 0) {
      return `Zone ${position + 1}: limits must be numbers of 0 or more.`;
    }
    if (range.min >= range.max) {
      return `Zone ${position + 1}: min must be below max.`;
    }
    if (range.max > ZONE_LIMIT[type]) {
      return `Zone ${position + 1}: limits go up to ${ZONE_LIMIT[type]}.`;
    }
  }
  const pace = type === TrainingZoneType.PACE;
  for (let position = 1; position < ranges.length; position++) {
    const [previous, current] = [ranges[position - 1], ranges[position]];
    const ordered = pace
      ? current.max <= previous.min
      : current.min >= previous.max;
    if (!ordered) {
      return pace
        ? `Zone ${position + 1} overlaps zone ${position}: list pace zones from the slowest, each faster than the one before.`
        : `Zone ${position + 1} overlaps zone ${position}: list zones from the lowest, each above the one before.`;
    }
  }
  return null;
}

export type ZoneSetPlan = {
  /** Rows of the set kept for its first zones, in order */
  reused: number[];
  /** How many zones need a new row */
  created: number;
  /** Rows of the set beyond its new count */
  surplus: number[];
  /** Other sets that give up the set's sports, with what they keep */
  trimmed: { zoneIds: number[]; sports: SportType[] }[];
  /** Other sets left without a sport, with the sports they had */
  removed: { zoneIds: number[]; sports: SportType[] }[];
  /**
   * Every row of the type in its new order: a row id, or the position of a
   * zone of the set that has no row yet. Indexes are positions in this list.
   */
  order: ({ zoneId: number } | { created: number })[];
};

/**
 * How to make `count` zones the set of `sports` among the rows of one type.
 * A sport has a single set, or its time in zones would count twice: other
 * sets let go of these sports, as in the web editor.
 */
export function planZoneSet(
  zones: StoredZone[],
  sports: SportType[],
  count: number,
): ZoneSetPlan {
  const target = setKey(sports);
  const taken = new Set(sports);
  const plan: ZoneSetPlan = {
    reused: [],
    created: 0,
    surplus: [],
    trimmed: [],
    removed: [],
    order: [],
  };
  const placeSet = () => {
    plan.order.push(
      ...plan.reused.map((zoneId) => ({ zoneId })),
      ...Array.from({ length: plan.created }, (_, created) => ({ created })),
    );
  };
  let placed = false;
  for (const set of groupZoneSets(zones)) {
    const ids = set.zones.map((zone) => zone.trainingZoneId);
    if (setKey(set.sports) === target) {
      plan.reused = ids.slice(0, count);
      plan.created = count - plan.reused.length;
      plan.surplus = ids.slice(count);
      placeSet();
      placed = true;
      continue;
    }
    const kept = set.sports.filter((sport) => !taken.has(sport));
    if (!kept.length) {
      plan.removed.push({ zoneIds: ids, sports: set.sports });
      continue;
    }
    if (kept.length < set.sports.length) {
      plan.trimmed.push({ zoneIds: ids, sports: kept });
    }
    plan.order.push(...ids.map((zoneId) => ({ zoneId })));
  }
  if (!placed) {
    plan.created = count;
    placeSet();
  }
  return plan;
}

export type PlannedZoneTarget = {
  targetId: number;
  zoneId: number;
  sport: SportType;
};

/**
 * Where the zone targets of planned sessions go once `plan` is applied. A
 * session follows its sport: one whose sport moves to the new set, or whose
 * set is deleted, targets the zone of the same rank in the new set. A target
 * with no zone left (a surplus row, or a rank the new set lacks) is lost:
 * watches would get the step without a target.
 */
export function planTargetMoves(
  zones: StoredZone[],
  plan: ZoneSetPlan,
  sports: SportType[],
  count: number,
  targets: PlannedZoneTarget[],
): { moved: { targetId: number; position: number }[]; lost: number[] } {
  const rank = new Map<number, number>();
  for (const set of groupZoneSets(zones)) {
    set.zones.forEach((zone, position) =>
      rank.set(zone.trainingZoneId, position),
    );
  }
  const surplus = new Set(plan.surplus);
  const removed = new Set(plan.removed.flatMap((set) => set.zoneIds));
  const trimmed = new Set(plan.trimmed.flatMap((set) => set.zoneIds));
  const moved: { targetId: number; position: number }[] = [];
  const lost: number[] = [];
  for (const target of targets) {
    const follows =
      removed.has(target.zoneId) ||
      (trimmed.has(target.zoneId) && sports.includes(target.sport));
    if (surplus.has(target.zoneId)) {
      lost.push(target.targetId);
    } else if (follows) {
      const position = rank.get(target.zoneId)!;
      if (position < count) moved.push({ targetId: target.targetId, position });
      else lost.push(target.targetId);
    }
  }
  return { moved, lost };
}
