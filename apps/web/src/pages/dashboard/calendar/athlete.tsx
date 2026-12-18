import { useAthleteInfo } from '@/hooks/use-athlete-info';
import { m } from '@/paraglide/messages';
import { AthleteCalendarView } from '@/views/dashboard/athlete-calendar-view';
import { useParams } from 'react-router-dom';

export function AthleteCalendarPage() {
  const { athleteId } = useParams();
  const { athlete, isCurrentUser } = useAthleteInfo({
    athleteId: athleteId ? Number.parseInt(athleteId, 10) : undefined,
  });

  const firstName = athlete?.user?.firstName ?? '';
  const lastName = athlete?.user?.lastName ?? '';
  const title =
    isCurrentUser || !(firstName || lastName)
      ? m.calendar()
      : m.athlete_calendar_of({ firstName, lastName });

  return (
    <>
      <title>{title}</title>
      <AthleteCalendarView athleteId={Number(athleteId)} />
    </>
  );
}
