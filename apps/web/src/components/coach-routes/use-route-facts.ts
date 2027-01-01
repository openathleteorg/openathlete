import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { sportTypeLabelMap } from '@/utils/label-map/core';
import { getDateLocale } from '@/utils/locales';

import type { SPORT_TYPE } from '@openathlete/shared';

type Facts = {
  /** Null when it is not known, left out where it goes without saying */
  sport?: SPORT_TYPE | null;
  distance: number;
  elevationGain: number | null;
  source: string | null;
  startDate?: Date;
};

/** A route in one line: when it was recorded, its sport, how long, how hilly, whose track */
export function useRouteFacts() {
  const units = useUnits();
  return ({ startDate, sport, distance, elevationGain, source }: Facts) =>
    [
      startDate &&
        new Date(startDate).toLocaleDateString(getDateLocale(getLocale()), {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }),
      sport === null
        ? m.coach_routes_sport_unset()
        : sport && sportTypeLabelMap[sport],
      `${units.formatDist(distance)} ${units.distanceUnit}`,
      elevationGain !== null &&
        `${units.elevation(elevationGain)} ${units.elevationLabel} ↑`,
      source,
    ]
      .filter(Boolean)
      .join(' · ');
}
