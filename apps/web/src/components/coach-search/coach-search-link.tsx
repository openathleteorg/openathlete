import { useGetMyCoachesQuery } from '@/api/athlete';
import { useInstanceInfoQuery } from '@/api/instance';
import { useSpaceContext } from '@/contexts/space';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { Link } from 'react-router-dom';

/** Opens the "I'm looking for a coach" form of the settings' Coaches tab */
export const COACH_SEARCH_PARAM = 'coachSearch';

/**
 * "Looking for a coach?", where an athlete without one notices it: only
 * where the instance takes these requests (the hosted one).
 */
export function CoachSearchLink({ onClick }: { onClick?: () => void }) {
  const { space } = useSpaceContext();
  const { data: instance } = useInstanceInfoQuery();
  const { data: coaches } = useGetMyCoachesQuery();
  if (
    space !== 'ATHLETE' ||
    !instance?.coachSearch ||
    coaches === undefined ||
    coaches.length
  ) {
    return null;
  }
  return (
    <Link
      to={`${getPath(['dashboard', 'settings'])}?tab=coaches&${COACH_SEARCH_PARAM}=open`}
      onClick={onClick}
      className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
    >
      {m.coach_search_title()}
    </Link>
  );
}
