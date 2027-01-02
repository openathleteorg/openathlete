import { useGetMyCoachedAthletesQuery } from '@/api/athlete';
import { useFeature } from '@/hooks/use-feature';

import { Feature } from '@openathlete/shared';

/**
 * Who may plan side by side. The view needs two athletes and a coach has one
 * demo athlete at most, so a pair is open as soon as the demo is in it.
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
    /** No pair of this coach is open */
    locked: locked && demoId === undefined,
    /** Shown first when only the pairs with the demo athlete are open */
    firstId: locked ? demoId : undefined,
    isLocked: (...pair: (number | undefined)[]) =>
      locked && (demoId === undefined || !pair.includes(demoId)),
  };
}
