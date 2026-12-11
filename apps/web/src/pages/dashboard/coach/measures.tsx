import { BulkMeasuresView } from '@/components/bulk-measures/bulk-measures-view';
import { FeatureGate } from '@/components/supporter-perks/locks';
import { useSpaceContext } from '@/contexts/space';
import { m } from '@/paraglide/messages';
import { useEffect } from 'react';

import { Feature } from '@openathlete/shared';

export function CoachMeasuresPage() {
  const { space, setSpace } = useSpaceContext();
  // Reached from a link: show the coach's sidebar, once, on arrival
  useEffect(() => {
    if (space !== 'COACH') setSpace('COACH', { stay: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <title>{m.bulk_button()}</title>
      <FeatureGate feature={Feature.COACH_BULK_MEASURES} place="bulk_measures">
        <BulkMeasuresView />
      </FeatureGate>
    </>
  );
}

export default CoachMeasuresPage;
