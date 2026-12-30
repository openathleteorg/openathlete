import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { getPath } from '@/routes/paths';
import { AthleteSummaryView } from '@/views/dashboard/athlete-summary-view';
import { Navigate, useParams } from 'react-router-dom';

/** On a large screen the athlete's calendar already carries all of it */
export function AthleteSummaryPage() {
  const { athleteId } = useParams<{ athleteId: string }>();
  const isMobile = useIsMobile();
  if (!isMobile) {
    return (
      <Navigate
        to={`${getPath(['dashboard', 'calendar'])}/${athleteId}`}
        replace
      />
    );
  }
  return (
    <>
      <title>{m.summary()}</title>
      <AthleteSummaryView athleteId={Number(athleteId)} />
    </>
  );
}
