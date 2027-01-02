import { useGetMyCoachedAthletesQuery } from '@/api/athlete';
import { useFeature } from '@/hooks/use-feature';

import { Feature } from '@openathlete/shared';

/**
 * Who may plan side by side. Without a Coach plan, only the column
 * of the demo athlete opens, as with the other coach tools.
 */
export function useSideBySideAccess() {
  const { locked, hidden } = useFeature(Feature.COACH_SIDE_BY_SIDE);
  const { data: athletes = [] } = useGetMyCoachedAthletesQuery();
  const demoId = athletes.find(
    ({ user }) => user?.demoOwnerId != null,
  )?.athleteId;
  return {
    /** Nothing to show: this build sells no Coach plan, or there is no pair */
    hidden: hidden || athletes.length < 2,
    /** No athlete of this coach is open */
    locked: locked && demoId === undefined,
    /** Shown first when only the demo athlete is open */
    firstId: locked ? demoId : undefined,
    isLocked: (athleteId: number | undefined) =>
      locked && (demoId === undefined || athleteId !== demoId),
  };
}
