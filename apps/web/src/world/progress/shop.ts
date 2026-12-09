import {
  WORLD_CATALOGUE,
  type WorldItem,
  type WorldItemKind,
  unlocked,
  worldItem,
} from '@openathlete/shared';

import type { RiderLook } from '../rider/look';

/** Which part of the look each kind of item is */
export const LOOK_KEY: Record<WorldItemKind, keyof RiderLook> = {
  jersey: 'jersey',
  design: 'design',
  helmet: 'helmet',
  helmetStyle: 'helmetStyle',
  bike: 'bike',
  frame: 'frame',
  wheels: 'wheels',
};

export const itemId = (kind: WorldItemKind, value: number | string) =>
  `${kind}:${typeof value === 'number' ? value.toString(16).padStart(6, '0') : value}`;

/** The shop's items a look wears, one per kind */
export function lookItems(look: RiderLook): WorldItem[] {
  return (Object.keys(LOOK_KEY) as WorldItemKind[])
    .map((kind) =>
      worldItem(itemId(kind, look[LOOK_KEY[kind]] as number | string)),
    )
    .filter((item): item is WorldItem => item !== null);
}

/**
 * Whether the rider has an item: bought, or free (a level's reward from
 * that level on)
 */
export const owns = (
  owned: ReadonlySet<string>,
  item: WorldItem,
  level: number,
) => owned.has(item.id) || (item.price === 0 && unlocked(item, level));

/** The items a look wears that the rider does not have: tried on only */
export const triedOn = (
  look: RiderLook,
  owned: ReadonlySet<string>,
  level: number,
) => lookItems(look).filter((item) => !owns(owned, item, level));

/** A look with what is only tried on put back as it was */
export function keepOwned(
  look: RiderLook,
  before: RiderLook,
  owned: ReadonlySet<string>,
  level: number,
): RiderLook {
  const kept = { ...look };
  for (const item of triedOn(look, owned, level)) {
    const key = LOOK_KEY[item.kind];
    (kept as Record<string, unknown>)[key] = before[key];
  }
  return kept;
}

/** An item by its kind and value */
export const itemFor = (kind: WorldItemKind, value: number | string) =>
  worldItem(itemId(kind, value));

/**
 * The next thing to save for: the cheapest item not yet owned, open at the
 * rider's level and bought with Sparks, that is no dream, else the
 * cheapest dream
 */
export function nextGoal(
  owned: ReadonlySet<string>,
  level: number,
): WorldItem | null {
  const missing = WORLD_CATALOGUE.filter(
    (item) =>
      item.price > 0 && unlocked(item, level) && !owns(owned, item, level),
  ).sort((a, b) => a.price - b.price);
  return missing.find((item) => !item.dream) ?? missing[0] ?? null;
}
