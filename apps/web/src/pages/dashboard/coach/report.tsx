import { StaffReportView } from '@/components/staff-report/staff-report-view';
import { FeatureGate } from '@/components/supporter-perks/locks';
import { useSpaceContext } from '@/contexts/space';
import { m } from '@/paraglide/messages';
import { useEffect } from 'react';

import { Feature } from '@openathlete/shared';

export function CoachReportPage() {
  const { space, setSpace } = useSpaceContext();
  // Reached from the Monday email: show the coach's sidebar, once, on arrival
  useEffect(() => {
    if (space !== 'COACH') setSpace('COACH', { stay: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <title>{m.staff_report_title()}</title>
      <FeatureGate feature={Feature.COACH_READINESS} place="staff_report">
        <StaffReportView />
      </FeatureGate>
    </>
  );
}

export default CoachReportPage;
