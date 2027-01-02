import { z } from 'zod';

/** The sections of an activity's details, in their default order */
export const ACTIVITY_LAYOUT_SECTIONS = [
  'plan',
  'aiSummary',
  'statistics',
  'strength',
  'map',
  'charts',
  'laps',
  'zones',
  'decoupling',
  'feedback',
  'records',
  'corrections',
  'recording',
  'comments',
] as const;

export type ActivityLayoutSection = (typeof ACTIVITY_LAYOUT_SECTIONS)[number];

/**
 * Order of the sections of an activity, from top to bottom. Plain strings, not
 * an enum: an app one version ahead may name a section this one does not know.
 */
export const activityLayoutSchema = z.array(z.string().max(40)).max(40);

const isSection = (value: string): value is ActivityLayoutSection =>
  ACTIVITY_LAYOUT_SECTIONS.some((section) => section === value);

/**
 * The stored order, whatever it holds: every known section exactly once. A
 * section added since the order was saved goes after the one it follows by
 * default, rather than at the very end.
 */
export function readActivityLayout(value: unknown): ActivityLayoutSection[] {
  const parsed = activityLayoutSchema.safeParse(value);
  if (!parsed.success) return [...ACTIVITY_LAYOUT_SECTIONS];
  const order = [...new Set(parsed.data.filter(isSection))];
  ACTIVITY_LAYOUT_SECTIONS.forEach((section, index) => {
    if (order.includes(section)) return;
    // The sections before this one are all in the order by now
    const previous = ACTIVITY_LAYOUT_SECTIONS[index - 1];
    order.splice(previous ? order.indexOf(previous) + 1 : 0, 0, section);
  });
  return order;
}
