import { MonitoringView } from '@/components/monitoring/monitoring-view';
import { FeatureGate } from '@/components/supporter-perks/locks';
import { useSpaceContext } from '@/contexts/space';
import { useCoachFeatureFor } from '@/hooks/use-coach-feature';
import { m } from '@/paraglide/messages';
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';

import { Feature } from '@openathlete/shared';

export function MonitoringPage() {
  const { athleteId } = useParams<{ athleteId: string }>();
  const { space, setSpace } = useSpaceContext();
  // Reached from a link: show the coach's sidebar, once, on arrival
  useEffect(() => {
    if (space !== 'COACH') setSpace('COACH', { stay: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open on the demo athlete, whatever the plan
  const tool = useCoachFeatureFor(
    Feature.COACH_MONITORING_VIEW,
    Number(athleteId),
  );
  const view = <MonitoringView key={athleteId} athleteId={Number(athleteId)} />;

  return (
    <>
      <title>{m.monitoring_title()}</title>
      {tool.available ? (
        view
      ) : (
        <FeatureGate feature={Feature.COACH_MONITORING_VIEW} place="monitoring">
          {view}
        </FeatureGate>
      )}
    </>
  );
}

export default MonitoringPage;
