import { TriangleAlert } from 'lucide-react';

import { Cycle, SPORT_TYPE } from '@openathlete/shared';

import { periodNotice } from '../../calendar/utils/period-notice';
import { periodsAgainst } from '../../calendar/utils/unavailability';

/** The periods the session in the form goes against; saving stays possible */
export function PeriodNotice({
  startDate,
  sport,
  athleteId,
  cycles,
}: {
  startDate?: Date | null;
  sport?: SPORT_TYPE | null;
  athleteId?: number | null;
  cycles: Cycle[] | undefined;
}) {
  if (!startDate || !sport) return null;
  return periodsAgainst({ startDate, sport, athleteId }, cycles).map(
    (cycle) => {
      const { title, detail } = periodNotice(cycle, sport);
      return (
        <div
          key={cycle.cycleId}
          role="status"
          className="flex gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm"
          data-period-notice
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="min-w-0 break-words">
            <p className="font-medium">{title}</p>
            <p className="text-muted-foreground">{detail}</p>
          </div>
        </div>
      );
    },
  );
}
