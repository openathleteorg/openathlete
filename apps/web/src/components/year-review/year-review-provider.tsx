import { AnimatePresence } from 'framer-motion';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';

import { YearReviewAnnouncement } from './entry/year-review-announcement';
import { useYearReview } from './use-year-review';
import { YearReviewContext } from './year-review-context';
import { LaunchOrigin, YearReviewLaunch } from './year-review-launch';

/** `?yearReview=1` on any dashboard page opens the story */
const YEAR_REVIEW_PARAM = 'yearReview';

/**
 * Holds the year review of the dashboard: whether it is out, the one-time
 * announcement, and the story itself once launched.
 */
export function YearReviewProvider({ children }: { children: ReactNode }) {
  const entry = useYearReview();
  const { markSeen, review } = entry;
  const [origin, setOrigin] = useState<LaunchOrigin | null>(null);

  const open = useCallback(
    (from?: Element | null) => {
      const box = from?.getBoundingClientRect();
      setOrigin(
        box
          ? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
          : { x: window.innerWidth / 2, y: window.innerHeight / 2 },
      );
      markSeen();
    },
    [markSeen],
  );
  const close = useCallback(() => setOrigin(null), []);

  // A link that opens the story at once (the Monday email): no announcement
  // in between. Left in the address until the review is known to be there
  const [searchParams, setSearchParams] = useSearchParams();
  const asked = searchParams.has(YEAR_REVIEW_PARAM);
  const { available } = entry;
  useEffect(() => {
    if (!asked || !available) return;
    open();
    setSearchParams(
      (params) => {
        params.delete(YEAR_REVIEW_PARAM);
        return params;
      },
      { replace: true },
    );
  }, [asked, available, open, setSearchParams]);
  const value = { ...entry, open };

  return (
    <YearReviewContext.Provider value={value}>
      {children}
      {available && !entry.seen && !origin && !asked && (
        <YearReviewAnnouncement />
      )}
      {createPortal(
        <AnimatePresence>
          {origin && review && (
            <YearReviewLaunch
              key="year-review"
              origin={origin}
              review={review}
              onClose={close}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </YearReviewContext.Provider>
  );
}
