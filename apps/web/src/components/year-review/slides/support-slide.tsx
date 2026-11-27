import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { Heart } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect } from 'react';

import { formatNumber } from '../format';
import { after } from '../story/after';
import { Slide, Title } from '../story/slide';
import { SlideProps } from './types';

/** Below this, a year's climbing is not worth a figure */
const MIN_ELEVATION_METERS = 100;

/** Where the offer was reached from (PostHog, and the payment's source) */
export const YEAR_REVIEW_SUPPORT_SOURCE = 'year_review_slide';

/**
 * The last slide, for someone who is not a Supporter: the year they just
 * watched exists thanks to those who are. The athlete opened their review
 * themselves, so this is not counted among the mentions the app spaces out.
 * It is a slide of the story only: the shared image is the recap card.
 */
export function SupportSlide({
  review,
  onSupport,
}: SlideProps & { onSupport: () => void }) {
  const units = useUnits();
  const posthog = usePostHog();
  const { distance, elevationGain } = review.totals;
  const covered = `${formatNumber(Math.round(units.distanceValue(distance)))} ${units.distanceLabel}`;
  // A flat year says its distance alone
  const figures =
    elevationGain >= MIN_ELEVATION_METERS
      ? m.year_review_support_figures({
          distance: covered,
          elevation: `${formatNumber(Math.round(units.elevation(elevationGain)))} ${
            units.unitSystem === 'IMPERIAL' ? 'ft' : 'm'
          }`,
        })
      : m.year_review_support_figures_flat({ distance: covered });

  useEffect(() => {
    posthog?.capture(AnalyticsEvent.supporter_nudge_viewed, {
      source: YEAR_REVIEW_SUPPORT_SOURCE,
    });
  }, [posthog]);

  return (
    <Slide>
      <Heart className="yr-support-mark yr-reveal" aria-hidden />
      <Title delay={150}>{m.year_review_support_title()}</Title>
      <p className="yr-lead yr-reveal" style={after(400)}>
        {figures} {m.year_review_support_body({ nextYear: review.year + 1 })}
      </p>
      <div className="yr-actions yr-reveal" style={after(700)}>
        <button
          type="button"
          className="yr-button"
          data-variant="primary"
          onClick={() => {
            posthog?.capture(AnalyticsEvent.supporter_nudge_clicked, {
              source: YEAR_REVIEW_SUPPORT_SOURCE,
            });
            onSupport();
          }}
        >
          <Heart />
          {m.supporter_cta()}
        </button>
      </div>
    </Slide>
  );
}
