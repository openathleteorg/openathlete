import { TrainingLoadCalculationType } from '@/api/training-load/training-load.api';
import { useTrainingLoadHistoryQuery } from '@/api/training-load/training-load.hooks';
import { useCalendarDisplay } from '@/components/calendar/hooks/use-calendar-display';
import {
  CTL_LOOKBACK_MONTHS,
  hasChronicHistory,
} from '@/utils/training-load-status';
import { startOfDay, subMonths } from 'date-fns';
import { useMemo } from 'react';

/**
 * Whether the A:C ratio is shown: the athlete chose it, and the CTL has had
 * the time to build up. The history is the one the dashboard reads the CTL
 * status from, so both share one request.
 */
export function useAcRatioShown(athleteId?: number): boolean {
  const { display } = useCalendarDisplay();
  const chosen = display.summary.acRatio;
  const historyEnd = useMemo(() => startOfDay(new Date()), []);
  const historyStart = useMemo(
    () => subMonths(historyEnd, CTL_LOOKBACK_MONTHS),
    [historyEnd],
  );
  const { data: history } = useTrainingLoadHistoryQuery(
    TrainingLoadCalculationType.TRIMP,
    historyStart,
    historyEnd,
    athleteId,
    chosen,
  );
  return chosen && history !== undefined && hasChronicHistory(history);
}
