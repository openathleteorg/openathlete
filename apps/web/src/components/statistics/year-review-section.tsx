import { useGetMyAthleteQuery } from '@/api/athlete';
import { useGetRecordsQuery } from '@/api/record';
import {
  useStatisticsDaysQuery,
  useStatisticsOverviewQuery,
} from '@/api/statistics';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { sportTypeLabelMap } from '@/utils/label-map/core';
import { getDateFnsLocale } from '@/utils/locales';
import { formatNumber } from '@/utils/number-format';
import { canShareFiles } from '@/utils/share-file';
import { format, parseISO } from 'date-fns';
import { Download, Share2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { formatDuration } from '@openathlete/shared';

import { useHasGarminData } from '../garmin-attribution/garmin-source';
import { SupporterNudge } from '../supporter/supporter-nudge';
import { useSupporterNudge } from '../supporter/use-supporter-nudge';
import { Button } from '../ui/button';
import { Card, CardContent } from '../ui/card';
import { MetricTile } from '../ui/metric-tile';
import { Skeleton } from '../ui/skeleton';
import { StatSection } from './stat-section';
import { SegmentTabs } from './statistics-tabs';
import { shareImageCard } from './year-card';
import { yearReview } from './year-review-data';

interface P {
  athleteId: number;
  firstActivityDate: Date | null | undefined;
}

/** Active days before a year review mentions Supporter */
const YEAR_REVIEW_NUDGE_MIN_DAYS = 30;

function Review({
  athleteId,
  year,
  visible,
}: {
  athleteId: number;
  year: number;
  visible: boolean;
}) {
  const units = useUnits();
  const locale = getDateFnsLocale(getLocale());
  const from = new Date(year, 0, 1);
  const to = new Date(year, 11, 31, 23, 59, 59);
  const params = { athleteId, from, to };
  const hasGarminData = useHasGarminData(athleteId);
  const { data: days } = useStatisticsDaysQuery(params, visible);
  const { data: overview } = useStatisticsOverviewQuery(params, visible);
  const { data: records } = useGetRecordsQuery(
    { athleteId, from, to },
    { enabled: visible },
  );
  const { data: me } = useGetMyAthleteQuery();
  // A year worth the name, looked at by its own athlete
  const supporterNudge = useSupporterNudge(
    'year_review',
    String(year),
    visible &&
      me?.athleteId === athleteId &&
      (days?.days.length ?? 0) >= YEAR_REVIEW_NUDGE_MIN_DAYS,
  );
  if (!days || !overview) {
    return (
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-20 rounded-lg" />
        ))}
      </div>
    );
  }
  if (days.days.length === 0) {
    return (
      <Card className="gap-0 py-0">
        <CardContent className="p-6 text-center text-sm text-muted-foreground">
          {m.no_data_for_period()}
        </CardContent>
      </Card>
    );
  }
  const review = yearReview(days.days, year);
  const mainSport = overview.sports[0];
  const figures = [
    {
      label: m.statistics_time_in_motion(),
      value: `${Math.round(review.movingTime / 3600)}`,
      unit: 'h',
    },
    {
      label: m.distance(),
      value: formatNumber(units.distanceValue(review.distance)),
      unit: units.distanceLabel,
    },
    {
      label: m.elevation_gain(),
      value: formatNumber(units.elevation(review.elevationGain)),
      unit: units.elevationLabel,
    },
    { label: m.statistics_activities(), value: `${review.activities}` },
    { label: m.statistics_review_active_days(), value: `${review.activeDays}` },
    {
      label: m.statistics_review_streak(),
      value: `${review.longestStreak}`,
      unit: m.statistics_review_days(),
    },
    ...(review.biggestDay
      ? [
          {
            label: m.statistics_review_biggest_day(),
            value: formatDuration(review.biggestDay.movingTime),
            caption: format(parseISO(review.biggestDay.date), 'PP', { locale }),
          },
        ]
      : []),
    ...(review.biggestWeek
      ? [
          {
            label: m.statistics_review_biggest_week(),
            value: formatDuration(review.biggestWeek.movingTime),
            caption: format(parseISO(review.biggestWeek.start), 'PP', {
              locale,
            }),
          },
        ]
      : []),
  ];
  return (
    <div className="space-y-4" data-year-review>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {figures.map((figure) => (
          <MetricTile key={figure.label} {...figure} />
        ))}
      </div>
      {mainSport && (
        <p className="text-sm text-muted-foreground">
          {m.statistics_review_main_sport({
            sport: sportTypeLabelMap[mainSport.sport],
            distance: `${units.formatDist(mainSport.distance)} ${units.distanceLabel}`,
            count: records?.length ?? 0,
          })}
        </p>
      )}
      <Button
        variant="outline"
        className="h-11 md:h-9"
        data-year-share
        onClick={() =>
          shareImageCard({
            name: 'openathlete-year',
            title: m.statistics_review_title({ year }),
            lines: figures
              .slice(0, 6)
              .map(({ label, value, unit }) => [
                label,
                unit ? `${value} ${unit}` : value,
              ]),
            attribution: hasGarminData
              ? m.garmin_attribution_insights()
              : undefined,
          }).catch(() => toast.error(m.year_review_share_failed()))
        }
      >
        {canShareFiles() ? (
          <>
            <Share2 className="size-4" />
            {m.statistics_review_share()}
          </>
        ) : (
          <>
            <Download className="size-4" />
            {m.year_review_save_image()}
          </>
        )}
      </Button>
      {supporterNudge && (
        <SupporterNudge source="year_review">
          {m.supporter_nudge_year_review({ year })}
        </SupporterNudge>
      )}
    </div>
  );
}

/** A year at a glance: free, and shared only when the athlete says so. */
export function YearReviewSection({ athleteId, firstActivityDate }: P) {
  const current = new Date().getFullYear();
  const first = firstActivityDate?.getFullYear() ?? current;
  const years = Array.from(
    { length: current - first + 1 },
    (_, index) => current - index,
  );
  const [year, setYear] = useState(current);
  return (
    <StatSection plain id="review" title={m.statistics_view_review()}>
      {(visible) => (
        <div className="space-y-4">
          <SegmentTabs
            secondary
            label={m.statistics_view_review()}
            value={String(year)}
            onChange={(value) => setYear(Number(value))}
            items={years.map((value) => ({
              id: String(value),
              label: () => String(value),
            }))}
          />
          <Review athleteId={athleteId} year={year} visible={visible} />
        </div>
      )}
    </StatSection>
  );
}
