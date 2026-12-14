import { ActivityComparisonChart } from '@/components/activity-analysis/activity-comparison-chart';
import {
  ActivityComparisonTable,
  ComparedSideBadge,
} from '@/components/activity-analysis/activity-comparison-table';
import { CompareActivityDialog } from '@/components/activity-analysis/compare-activity-dialog';
import {
  useActivityComparison,
  useComparedStreams,
} from '@/components/activity-analysis/use-activity-comparison';
import { EventHeading } from '@/components/event-details/event-heading';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageLoader } from '@/components/ui/loader';
import { PageTitle } from '@/components/ui/page-title';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppBar } from '@/hooks/use-app-bar';
import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { activityComparePath, activityPath } from '@/routes/paths';
import { ArrowLeft, ArrowRightLeft, Maximize2, Replace } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { ActivityEvent } from '@openathlete/shared';

interface P {
  eventId: number;
  otherEventId: number;
}

/**
 * Activity A against activity B, of the same athlete and sport. Each part is
 * a card in one column, so that what reads both activities (the summary
 * table, then their charts) stacks the same way on a phone.
 */
export function ActivityCompareView({ eventId, otherEventId }: P) {
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();
  const comparison = useActivityComparison(eventId, otherEventId);
  const streams = useComparedStreams(
    eventId,
    otherEventId,
    comparison.status === 'ready',
  );
  const [picking, setPicking] = useState(false);

  const appBar = useMemo(
    () => ({ title: m.activity_compare_title(), back: true }),
    [],
  );
  useAppBar(appBar);

  // Opened straight from a link, A's page is the way back
  const goBack = () =>
    location.key === 'default' ? navigate(activityPath(eventId)) : navigate(-1);

  if (comparison.status === 'pending') return <PageLoader />;

  return (
    <div
      className="mx-auto w-full max-w-6xl space-y-4 p-4"
      data-activity-compare-page
    >
      <title>{m.activity_compare_title()}</title>
      <div className="flex items-center gap-2">
        {!isMobile && (
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0"
            onClick={goBack}
            aria-label={m.ui_back()}
          >
            <ArrowLeft className="size-5" />
          </Button>
        )}
        <PageTitle desktopOnly className="min-w-0 flex-1">
          {m.activity_compare_title()}
        </PageTitle>
        {comparison.status === 'ready' && (
          <div className="ml-auto flex shrink-0 gap-2">
            <Button
              variant="outline"
              className="h-11"
              onClick={() =>
                navigate(activityComparePath(otherEventId, eventId), {
                  replace: true,
                })
              }
              data-compare-swap
            >
              <ArrowRightLeft className="size-4" />
              {m.activity_compare_swap()}
            </Button>
            <Button
              variant="outline"
              className="h-11"
              onClick={() => setPicking(true)}
              aria-label={m.activity_compare_change_label()}
              title={m.activity_compare_change_label()}
              data-compare-change
            >
              <Replace className="size-4" />
              {m.activity_compare_change()}
            </Button>
          </div>
        )}
      </div>

      {comparison.status === 'problem' ? (
        <p className="text-muted-foreground" data-activity-compare-problem>
          {comparison.problem === 'notFound'
            ? m.activity_not_found()
            : m.activity_compare_not_comparable()}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <ComparedActivity side="a" event={comparison.a} />
            <ComparedActivity side="b" event={comparison.b} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{m.statistics()}</CardTitle>
            </CardHeader>
            <CardContent className="px-3 sm:px-6">
              <ActivityComparisonTable
                a={comparison.a}
                b={comparison.b}
                streams={streams.status === 'settled' ? streams : undefined}
              />
            </CardContent>
          </Card>
          {streams.status === 'pending' ? (
            <Card data-activity-compare-chart-loading>
              <CardHeader>
                <CardTitle>{m.activity_charts_title()}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </CardContent>
            </Card>
          ) : (
            <ActivityComparisonChart
              // A cursor or axis picked for one pair means nothing for the next
              key={`${eventId}-${otherEventId}`}
              a={streams.a}
              b={streams.b}
              failed={streams.failed}
              sport={comparison.a.sport}
            />
          )}
          <CompareActivityDialog
            event={comparison.a}
            open={picking}
            onOpenChange={setPicking}
            onPick={(id) => {
              setPicking(false);
              navigate(activityComparePath(eventId, id), { replace: true });
            }}
          />
        </>
      )}
    </div>
  );
}

function ComparedActivity({
  side,
  event,
}: {
  side: 'a' | 'b';
  event: ActivityEvent;
}) {
  return (
    <div
      className="flex items-start gap-3 rounded-xl border bg-card p-3"
      data-compared-activity={side}
    >
      <ComparedSideBadge side={side} className="mt-0.5" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="font-semibold">
          <EventHeading event={event} />
        </div>
        <p className="text-sm text-muted-foreground">
          {new Date(event.startDate).toLocaleString(getLocale(), {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })}
        </p>
      </div>
      <Button
        asChild
        variant="ghost"
        size="icon"
        className="size-11 shrink-0"
        aria-label={m.activity_open_page()}
        title={m.activity_open_page()}
      >
        <Link to={activityPath(event.eventId)}>
          <Maximize2 className="size-4" />
        </Link>
      </Button>
    </div>
  );
}
