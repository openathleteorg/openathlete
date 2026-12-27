import { useGetMyAthleteQuery } from '@/api/athlete';
import { useGetLatestMetricsQuery } from '@/api/metric/metric.hooks';
import { useRouteCandidatesQuery } from '@/api/training-route';
import { useAthleteTrainingZones } from '@/hooks/use-training-zones';
import { useUnits } from '@/hooks/use-units';

import { METERS_PER_FOOT, SPORT_TYPE } from '@openathlete/shared';

import { metricValues } from '../workout/workout-profile';
import {
  type PlannedSession,
  type SessionPreset,
  sessionPreset,
} from './session-preset';

/**
 * What the planner starts with for a session, null while its athlete's paces
 * load. Those that do not load are left out: the length is only a proposal.
 */
export function useSessionPreset(
  session: PlannedSession,
  /** The session's athlete; the signed-in user by default */
  athleteId?: number,
): SessionPreset | null {
  const units = useUnits();
  const me = useGetMyAthleteQuery();
  const zones = useAthleteTrainingZones(athleteId);
  const metrics = useGetLatestMetricsQuery(
    athleteId ?? me.data?.athleteId ?? undefined,
  );
  const runs = useRouteCandidatesQuery(
    { athleteId },
    {
      sport:
        session.sport === SPORT_TYPE.TRAIL_RUNNING
          ? SPORT_TYPE.TRAIL_RUNNING
          : SPORT_TYPE.RUNNING,
    },
  );

  if (me.isLoading || zones.isLoading || metrics.isLoading || runs.isLoading)
    return null;
  return sessionPreset(
    session,
    {
      metrics: metricValues(metrics.data),
      zones: zones.zones,
      runs: runs.data?.pages[0]?.runs ?? [],
    },
    {
      distance: 1 / units.distanceValue(1),
      elevation: units.unitSystem === 'IMPERIAL' ? METERS_PER_FOOT : 1,
    },
  );
}
