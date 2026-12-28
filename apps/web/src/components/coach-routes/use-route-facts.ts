import { useUnits } from '@/hooks/use-units';
import { getLocale } from '@/paraglide/runtime';
import { getDateLocale } from '@/utils/locales';

type Facts = {
  distance: number;
  elevationGain: number | null;
  source: string | null;
  startDate?: Date;
};

/** A route in one line: when it was run, how long, how hilly, whose track */
export function useRouteFacts() {
  const units = useUnits();
  return ({ startDate, distance, elevationGain, source }: Facts) =>
    [
      startDate &&
        new Date(startDate).toLocaleDateString(getDateLocale(getLocale()), {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }),
      `${units.formatDist(distance)} ${units.distanceUnit}`,
      elevationGain !== null &&
        `${units.elevation(elevationGain)} ${units.elevationLabel} ↑`,
      source,
    ]
      .filter(Boolean)
      .join(' · ');
}
