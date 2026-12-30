import { useOwnCustomMetricsQuery } from '@/api/custom-metric';
import { useCreateCycleMutation, useDeleteCycleMutation } from '@/api/cycle';
import { useCreateInjuryMutation, useGetInjuriesQuery } from '@/api/injury';
import { useGetLatestMetricsQuery, useGetMetricsQuery } from '@/api/metric';
import { CoachMeasures } from '@/components/metrics/coach-measures';
import { InjuryForm, InjuryFormValues } from '@/components/metrics/injury-form';
import { InjuryLogsTable } from '@/components/metrics/injury-logs-table';
import { MetricDetail } from '@/components/metrics/metric-detail';
import { MetricList } from '@/components/metrics/metric-list';
import { MetricQuickEntry } from '@/components/metrics/metric-quick-entry';
import { SleepNight } from '@/components/metrics/sleep-night';
import { usePinnedMetrics } from '@/components/metrics/use-pinned-metrics';
import {
  EarlyAccessChip,
  FeatureGate,
} from '@/components/supporter-perks/locks';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { PageTitle } from '@/components/ui/page-title';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAthleteInfo } from '@/hooks/use-athlete-info';
import { useFeature } from '@/hooks/use-feature';
import { useIsMobile } from '@/hooks/use-mobile';
import { useSetPageActions } from '@/hooks/use-page-actions';
import { m } from '@/paraglide/messages';
import { metricTypeLabelMap } from '@/utils/label-map/core/metric-type.label-map';
import { endOfDay, format, startOfDay, subDays } from 'date-fns';
import { Plus } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  CYCLE_KIND,
  type Cycle,
  Feature,
  METRIC_TYPE,
} from '@openathlete/shared';

/** Enough for the 60 values of a baseline, without years of daily data */
const LIST_WINDOW_DAYS = 120;

interface P {
  athleteId?: number;
}

export function MetricsView({ athleteId }: P) {
  const isMobile = useIsMobile();
  const [chosen, setChosen] = useState<METRIC_TYPE | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isQuickEntryOpen, setIsQuickEntryOpen] = useState(false);
  const [tab, setTab] = useState('tracking');
  const [isInjuryFormOpen, setIsInjuryFormOpen] = useState(false);
  const createInjury = useCreateInjuryMutation(athleteId);
  const createCycle = useCreateCycleMutation();
  const deleteCycle = useDeleteCycleMutation();
  // Suggestions for the body part field: what the athlete logged before
  const { data: injuries = [] } = useGetInjuriesQuery(athleteId);

  const from = useMemo(
    () => subDays(new Date(), LIST_WINDOW_DAYS).toISOString().slice(0, 10),
    [],
  );
  const { data: latest = {}, isPending: isLoadingLatest } =
    useGetLatestMetricsQuery(athleteId);
  const { data: metrics = [], isPending: isLoadingMetrics } =
    useGetMetricsQuery(undefined, athleteId, from);
  const { athlete, isCurrentUser } = useAthleteInfo({ athleteId });
  const nights = useFeature(Feature.SLEEP_NIGHTS);
  // The coach's measures, on the athlete's own page
  const { data: coachMeasures = [] } = useOwnCustomMetricsQuery(isCurrentUser);
  const {
    pinned,
    togglePinned,
    isPending: isLoadingPinned,
  } = usePinnedMetrics(athleteId ?? 0);

  const firstPinnedWithData = pinned.find((type) => latest[type]);
  const firstWithData = Object.keys(latest)[0] as METRIC_TYPE | undefined;
  const selected =
    chosen ?? firstPinnedWithData ?? firstWithData ?? pinned[0] ?? null;

  const handleSelect = (type: METRIC_TYPE) => {
    setChosen(type);
    setIsDetailOpen(true);
  };

  const openQuickEntry = useCallback(() => setIsQuickEntryOpen(true), []);
  const openInjuryForm = useCallback(() => setIsInjuryFormOpen(true), []);
  // The action follows the active tab: enter values on tracking, add an
  // injury entry on the injuries tab
  const actions = useMemo(
    () =>
      tab === 'injuries'
        ? [{ label: m.injury_add(), icon: Plus, onClick: openInjuryForm }]
        : [
            {
              label: m.metrics_enter_values(),
              icon: Plus,
              onClick: openQuickEntry,
            },
          ],
    [tab, openQuickEntry, openInjuryForm],
  );
  useSetPageActions(actions);

  const pageTitle = isCurrentUser
    ? m.my_metrics()
    : m.metrics_of({
        firstName: athlete?.user?.firstName || '',
        lastName: athlete?.user?.lastName || '',
      });

  /**
   * The entry and, when the athlete asked for it, the period on the calendar
   * in the same step: the log records the injury, the period blocks training.
   * The period is created first, so an injury row never promises a block that
   * then failed.
   */
  const submitInjury = async (values: InjuryFormValues) => {
    // Read once, before the period: the message names the day it runs to
    const until = new Date(values.until ?? Date.now());
    let block: Cycle | undefined;
    if (values.blockTraining) {
      try {
        block = await createCycle.mutateAsync({
          name: values.location,
          description: values.context,
          kind: CYCLE_KIND.INJURY,
          startDate: startOfDay(new Date()),
          endDate: endOfDay(until),
          athleteId,
        });
      } catch {
        toast.error(m.failed_to_create_cycle());
        return;
      }
    }
    try {
      await createInjury.mutateAsync({
        location: values.location,
        painOutOf10: values.painOutOf10,
        status: values.status,
        context: values.context,
      });
      toast.success(
        values.blockTraining
          ? m.injury_logged_with_block({ date: format(until, 'dd/MM/yyyy') })
          : m.injury_logged(),
      );
      setIsInjuryFormOpen(false);
    } catch {
      // Trying again creates the period again
      if (block) deleteCycle.mutate(block.cycleId);
      toast.error(m.injury_create_failed());
    }
  };

  const knownLocations = [
    ...new Set(injuries.map((injury) => injury.location)),
  ];

  const detail = selected && (
    <MetricDetail
      // Each metric starts on its own range and with an empty form
      key={selected}
      type={selected}
      pinned={pinned.includes(selected)}
      onTogglePinned={() => togglePinned(selected)}
      athleteId={athleteId}
    />
  );

  return (
    <div className="w-full space-y-5 p-4 md:p-8">
      <div className="flex items-center justify-between gap-2">
        <PageTitle desktopOnly>{pageTitle}</PageTitle>
        {/* The desktop button reads the action the mobile top bar shows:
            enter values on tracking, add an injury entry on injuries */}
        <Button onClick={actions[0].onClick} className="hidden md:flex">
          <Plus className="mr-2 h-4 w-4" />
          {actions[0].label}
        </Button>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList>
          <TabsTrigger value="tracking">{m.metrics_tab_tracking()}</TabsTrigger>
          {!nights.hidden && (
            <TabsTrigger value="nights" className="gap-1.5">
              {m.metrics_tab_nights()}
              {/* On a phone it would push the other tabs out: the tab says it */}
              <EarlyAccessChip
                feature={Feature.SLEEP_NIGHTS}
                className="max-md:hidden"
              />
            </TabsTrigger>
          )}
          <TabsTrigger value="injuries">{m.injury_logs()}</TabsTrigger>
          {isCurrentUser && coachMeasures.length > 0 && (
            <TabsTrigger value="coach">
              {m.custom_metrics_athlete_title()}
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="tracking">
          {isLoadingLatest || isLoadingMetrics || isLoadingPinned ? (
            <div className="space-y-2 lg:max-w-sm">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} className="h-14 rounded-lg" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-8">
              <MetricList
                metrics={metrics}
                latest={latest}
                pinned={pinned}
                selected={isMobile ? null : selected}
                onSelect={handleSelect}
              />
              {!isMobile && detail}
            </div>
          )}
        </TabsContent>

        <TabsContent value="nights">
          <EarlyAccessChip
            feature={Feature.SLEEP_NIGHTS}
            className="mb-3 md:hidden"
          />
          <FeatureGate feature={Feature.SLEEP_NIGHTS} place="metrics-nights">
            <SleepNight athleteId={athleteId} />
          </FeatureGate>
        </TabsContent>

        <TabsContent value="injuries">
          <InjuryLogsTable athleteId={athleteId} />
        </TabsContent>

        {isCurrentUser && coachMeasures.length > 0 && (
          <TabsContent value="coach">
            <CoachMeasures metrics={coachMeasures} />
          </TabsContent>
        )}
      </Tabs>

      {isMobile && (
        <Dialog open={isDetailOpen} onOpenChange={setIsDetailOpen}>
          <DialogContent mobileFullscreen>
            <DialogTitle>
              {selected ? metricTypeLabelMap[selected] : m.metrics()}
            </DialogTitle>
            {detail}
          </DialogContent>
        </Dialog>
      )}

      <MetricQuickEntry
        open={isQuickEntryOpen}
        onOpenChange={setIsQuickEntryOpen}
        latest={latest}
        athleteId={athleteId}
      />

      <Dialog open={isInjuryFormOpen} onOpenChange={setIsInjuryFormOpen}>
        <DialogContent>
          <DialogTitle>{m.injury_add()}</DialogTitle>
          <InjuryForm
            locations={knownLocations}
            isLoading={createInjury.isPending || createCycle.isPending}
            onSubmit={submitInjury}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
