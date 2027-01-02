import { SideBySideView } from '@/components/side-by-side/side-by-side-view';
import { useSpaceContext } from '@/contexts/space';
import { useFeature } from '@/hooks/use-feature';
import { m } from '@/paraglide/messages';
import { useEffect } from 'react';

import { Feature } from '@openathlete/shared';

export function SideBySidePage() {
  const { space, setSpace } = useSpaceContext();
  const { hidden } = useFeature(Feature.COACH_SIDE_BY_SIDE);
  // Reached from a saved address: show the coach's sidebar, once, on arrival
  useEffect(() => {
    if (space !== 'COACH') setSpace('COACH', { stay: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <title>{m.side_by_side_title()}</title>
      {!hidden && <SideBySideView />}
    </>
  );
}

export default SideBySidePage;
