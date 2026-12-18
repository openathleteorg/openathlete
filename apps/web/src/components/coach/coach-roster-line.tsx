import { useGetSentAthleteInvitationsQuery } from '@/api/athlete';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { Link } from 'react-router-dom';

/**
 * Under the coach dashboard's title: the invitations nobody answered yet,
 * which the athletes tab lets the coach remind. Nothing when nobody is
 * awaited.
 */
export function CoachRosterLine() {
  const { data: pending = [] } = useGetSentAthleteInvitationsQuery({
    enabled: true,
  });
  if (pending.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground" data-coach-pending>
      {m.coach_pending_invitations({ count: pending.length })}
      {' · '}
      <Link
        to={`${getPath(['dashboard', 'settings'])}?tab=athletes`}
        className="font-medium text-primary underline-offset-2 hover:underline"
      >
        {m.coach_pending_invitations_action()}
      </Link>
    </p>
  );
}
