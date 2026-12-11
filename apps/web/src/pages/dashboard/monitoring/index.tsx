import { MonitoringView } from '@/components/monitoring/monitoring-view';
import { FeatureGate } from '@/components/supporter-perks/locks';
import { useSpaceContext } from '@/contexts/space';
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

  return (
    <>
      <title>{m.monitoring_title()}</title>
      <FeatureGate feature={Feature.COACH_MONITORING_VIEW} place="monitoring">
        <MonitoringView key={athleteId} athleteId={Number(athleteId)} />
      </FeatureGate>
    </>
  );
}

export default MonitoringPage;
