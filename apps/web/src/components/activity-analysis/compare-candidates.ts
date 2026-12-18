import { EVENT_TYPE, SPORT_TYPE, SeasonEvent } from '@openathlete/shared';

/** How far back the picker looks, from today */
export const COMPARE_PERIODS = ['3m', '1y', '2y'] as const;
export type ComparePeriod = (typeof COMPARE_PERIODS)[number];

// In days, not months: from a midnight to now, two years stay within the 731
// days the season endpoint serves, whatever the leap years and clock changes
const PERIOD_DAYS: Record<ComparePeriod, number> = {
  '3m': 91,
  '1y': 365,
  '2y': 729,
};

/**
 * The first local day of a period ending today: the picker lists from its
 * midnight, the athlete's day rather than UTC's.
 */
export function comparePeriodStart(
  period: ComparePeriod,
  today: Date = new Date(),
): Date {
  return new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - PERIOD_DAYS[period],
  );
}

/** Lower case and without accents, so "seance" finds "Séance" */
const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();

/**
 * The activities another one can be compared with: the athlete's others of
 * the same sport since `from`, whose name holds every word searched, the
 * most recent first.
 */
export function compareCandidates(
  events: SeasonEvent[],
  source: { eventId: number; sport: SPORT_TYPE },
  { search, from }: { search: string; from: Date },
): SeasonEvent[] {
  const words = fold(search).split(/\s+/).filter(Boolean);
  return events
    .filter(
      (event) =>
        event.type === EVENT_TYPE.ACTIVITY &&
        event.eventId !== source.eventId &&
        event.sport === source.sport &&
        new Date(event.startDate) >= from &&
        words.every((word) => fold(event.name).includes(word)),
    )
    .sort(
      (a, b) =>
        new Date(b.startDate).getTime() - new Date(a.startDate).getTime(),
    );
}
