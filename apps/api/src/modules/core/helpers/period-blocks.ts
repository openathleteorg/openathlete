import { Cycle } from '@openathlete/database';
import { SPORT_TYPE, periodAllowsSport } from '@openathlete/shared';

/**
 * Whether a period without training stands in the way of sessions about to
 * be planned. A full time off always does, on rest days too: the coach wants
 * to know. One that leaves some sports possible does only when a session in
 * another sport lands in it.
 */
export function periodBlocks(
  period: Pick<Cycle, 'kind' | 'allowedSports' | 'startDate' | 'endDate'>,
  landings: { sport?: `${SPORT_TYPE}` | null; startDate: Date }[],
): boolean {
  if (period.allowedSports.length === 0) return true;
  return landings.some(
    ({ sport, startDate }) =>
      !!sport &&
      startDate >= period.startDate &&
      startDate <= period.endDate &&
      !periodAllowsSport(period, sport),
  );
}
