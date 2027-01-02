import {
  useGetMyAthleteQuery,
  useGetMyCoachedAthletesQuery,
} from '@/api/athlete';
import { useAuthContext } from '@/contexts/auth';

export function useWorkoutTimeZone(
  athleteId: number | null | undefined,
  enabled: boolean,
) {
  const { user } = useAuthContext();
  const coaching = !!user?.roles.includes('COACH') && athleteId != null;
  const checkOwn = enabled && coaching && !!user?.roles.includes('ATHLETE');
  const { data: own, isLoading: ownPending } = useGetMyAthleteQuery({
    enabled: checkOwn,
  });
  const waitingForOwn = checkOwn && ownPending;
  const checkCoached =
    enabled && coaching && !waitingForOwn && own?.athleteId !== athleteId;
  const { data: athletes, isLoading: coachedPending } =
    useGetMyCoachedAthletesQuery({ enabled: checkCoached });

  // An account can be both an athlete and a coach. Only use its own
  // time zone for its own calendar.
  const timeZone = checkCoached
    ? athletes?.find((a) => a.athleteId === athleteId)?.user?.timeZone
    : (user?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  return {
    timeZone,
    pending: waitingForOwn || (checkCoached && coachedPending),
  };
}
