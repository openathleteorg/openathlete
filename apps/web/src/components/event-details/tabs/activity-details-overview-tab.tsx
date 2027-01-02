import { useGetEventStreamQuery } from '@/api/event';
import { useFirstView } from '@/hooks/use-first-view';
import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { computeHoverPin } from '@/utils/map-hover';
import { cn } from '@/utils/shadcn';
import { Fragment, type ReactNode, useMemo, useState } from 'react';

import {
  ActivityEvent,
  ActivityLayoutSection,
  ActivityStream,
} from '@openathlete/shared';

import { ActivityStreamsChart } from '../../activity-analysis/activity-streams-chart';
import { AiSummaryCard } from '../../activity-analysis/ai-summary-card';
import { CorrectionsCard } from '../../activity-analysis/corrections-card';
import { DecouplingCard } from '../../activity-analysis/decoupling-card';
import { availableLapSources, climbsOf } from '../../activity-analysis/laps';
import { LapsCard } from '../../activity-analysis/laps-card';
import { useLapOptions } from '../../activity-analysis/laps-options';
import { PlanBanner } from '../../activity-analysis/plan-banner';
import {
  ActivitySection,
  ActivitySectionNav,
  SectionAnchor,
} from '../../activity-analysis/section-nav';
import {
  XAxisKind,
  defaultXAxis,
  routeRange,
  xSeries,
} from '../../activity-analysis/stream-range';
import { ZonesCard } from '../../activity-analysis/zones-card';
import { ActivityRecordsCharts } from '../../records/activity-records-charts';
import { ChartRecord } from '../../records/record-metrics';
import { StrengthLogCard } from '../../strength/strength-log-card';
import { ActivityRecordNudge } from '../../supporter/activity-record-nudge';
import { ActivitySupporterNudge } from '../../supporter/activity-supporter-nudge';
import { Card, CardContent, CardHeader, CardTitle } from '../../ui/card';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs';
import { ActivityDetailsMap } from '../activity-details-map';
import { ActivityDetailsSelectionProvider } from '../activity-details-selection-context';
import { ActivityFeedbackDisplayCard } from '../activity-feedback-display-card';
import { ActivityLayoutEditor } from '../activity-layout-editor';
import { ActivityQuickEditCard } from '../activity-quick-edit-card';
import { ActivityStatistics } from '../activity-statistics';
import {
  ACTIVITY_ROUTE_KEYS,
  ACTIVITY_ROUTE_RESOLUTION,
  ACTIVITY_STREAM_RESOLUTION,
} from '../activity-stream-keys';
import { useActivityLayout } from '../use-activity-layout';

/** The sections that take one of the two columns */
const HALF_WIDTH = new Set<ActivityLayoutSection>([
  'statistics',
  'map',
  'zones',
  'decoupling',
  'feedback',
]);

type Part = 'summary' | 'charts' | 'laps' | 'analysis';

interface P {
  event: ActivityEvent;
  stream: ActivityStream | undefined;
  /** Weather and normalisation, for a phone: a tab of their own elsewhere */
  conditions?: ReactNode;
  /** Sections of the order rendered by the parent on a phone */
  recording?: ReactNode;
  comments?: ReactNode;
  /** The user is putting the sections in another order */
  arranging?: boolean;
  onArrangingDone?: () => void;
  isMyActivity: boolean;
  onAnswerFeedback?: () => void;
  onEditFeedback?: () => void;
  onReopenFeedback?: () => void;
}

export function ActivityDetailsOverviewTab({
  event,
  stream,
  conditions,
  recording,
  comments,
  arranging,
  onArrangingDone,
  isMyActivity,
  onAnswerFeedback,
  onEditFeedback,
  onReopenFeedback,
}: P) {
  const { order, save, reset } = useActivityLayout();
  const [hover, setHover] = useState<
    undefined | { index: number; time: number }
  >();
  // Until the athlete picks one, the axis follows the data
  const [xAxisChoice, setXAxisChoice] = useState<XAxisKind>();
  const xAxis = xAxisChoice ?? defaultXAxis(stream);

  // Measuring gaps from chart samples can mistake downsampling for a dropout.
  const { data: route } = useGetEventStreamQuery(
    event.eventId,
    ACTIVITY_ROUTE_RESOLUTION,
    ACTIVITY_ROUTE_KEYS,
    (stream?.latlng?.length ?? 0) >= ACTIVITY_STREAM_RESOLUTION,
  );
  const mapStream = route?.latlng?.length ? route : stream;
  const hoverPin = useMemo(
    () => computeHoverPin(mapStream?.latlng, mapStream?.time, hover),
    [hover, mapStream],
  );

  const fullDomain: [number, number] | undefined = useMemo(() => {
    const series = xSeries(stream, xAxis);
    return series?.length ? [series[0], series[series.length - 1]] : undefined;
  }, [stream, xAxis]);

  const lapOptions = useLapOptions(event, stream);
  const climbs = useMemo(() => {
    const climbs = climbsOf(stream);
    if (!stream || !mapStream || mapStream === stream) return climbs;
    return climbs.flatMap((climb) => {
      const range = routeRange(stream, mapStream, climb.start, climb.end);
      return range ? [{ ...climb, start: range[0], end: range[1] }] : [];
    });
  }, [stream, mapStream]);
  const mapPath =
    fullDomain && mapStream?.latlng?.length ? mapStream.latlng : undefined;
  const laps = event.segments?.filter(
    (segment) => segment.segmentType === 'LAP',
  );

  const feedbackCard = isMyActivity ? (
    <ActivityQuickEditCard
      event={event}
      isMyActivity={isMyActivity}
      onAnswerFeedback={onAnswerFeedback}
      onEditFeedback={onEditFeedback}
      onReopenFeedback={onReopenFeedback}
    />
  ) : (
    <ActivityFeedbackDisplayCard event={event} />
  );

  const hasLaps = useMemo(
    () => availableLapSources(lapOptions).length > 0,
    [lapOptions],
  );
  const id = (section: string) => `activity-${event.eventId}-${section}`;
  // What this activity has. A card may still find it has nothing to show.
  const present: Record<ActivityLayoutSection, boolean> = {
    plan: true,
    aiSummary: true,
    statistics: true,
    strength: !!event.strengthLog,
    map: !!mapPath,
    charts: !!stream,
    laps: true,
    zones: !!stream,
    decoupling: !!stream,
    feedback: true,
    records: true,
    corrections: !!stream?.time?.length,
    recording: !!recording,
    comments: !!comments,
  };
  // In a grid of two columns, side by side only next to another half
  const shown = order.filter((section) => present[section]);
  const isHalf = (section: ActivityLayoutSection) => {
    const index = shown.indexOf(section);
    return [shown[index - 1], shown[index + 1]].some(
      (neighbour) => neighbour && HALF_WIDTH.has(neighbour),
    );
  };
  // The jump links follow the order of the sections
  const anchors: Partial<Record<ActivityLayoutSection, ActivitySection>> = {
    statistics: { id: id('summary'), label: m.activity_section_summary() },
    charts: { id: id('charts'), label: m.activity_charts_title() },
    ...(hasLaps && {
      laps: { id: id('laps'), label: m.activity_laps_title() },
    }),
    [stream ? 'zones' : 'feedback']: {
      id: id('notes'),
      label: m.activity_section_notes(),
    },
  };
  const sections: ActivitySection[] = shown.flatMap((section) =>
    section === 'comments'
      ? // Their title is the anchor
        [
          {
            id: `event-comments-${event.eventId}`,
            label: m.event_comments_title(),
          },
        ]
      : (anchors[section] ?? []),
  );

  const isMobile = useIsMobile();
  const firstView = useFirstView(event);
  const [chosen, setPart] = useState<Part>('summary');
  const parts: { id: Part; label: string }[] = [
    { id: 'summary', label: m.activity_section_summary() },
    ...(stream
      ? [{ id: 'charts' as const, label: m.activity_charts_title() }]
      : []),
    ...(hasLaps
      ? [{ id: 'laps' as const, label: m.activity_laps_short() }]
      : []),
    ...(stream || conditions
      ? [{ id: 'analysis' as const, label: m.activity_analysis_tab() }]
      : []),
  ];
  // A tab may go with its data
  const part = parts.some(({ id }) => id === chosen) ? chosen : 'summary';
  const map = mapPath && (
    <ActivityDetailsMap
      className={cn(
        'col-span-2 border w-full',
        isMobile
          ? '-mx-4 w-auto border-x-0'
          : cn(
              'rounded-xl shadow-sm min-h-[300px]',
              isHalf('map') && 'sm:col-span-1',
            ),
        isMobile &&
          (part === 'charts'
            ? // Stays in sight: a finger on the charts moves the pin on it
              'sticky top-[calc(var(--safe-top)+var(--top-bar-height)+3.5rem)] z-10 h-40'
            : 'h-[34dvh] min-h-56'),
      )}
      // Its size changes with the tab, which the map reads once
      key={isMobile ? `map-${part}` : 'map'}
      polyline={mapPath}
      pins={hoverPin}
      distance={mapStream?.distance}
      time={mapStream?.time}
      timerPaused={mapStream?.timerPaused}
      climbs={climbs}
      drawTrack={isMobile && firstView}
    />
  );

  // Every section once, whatever its place: the order is the user's
  const blocks: Record<ActivityLayoutSection, ReactNode> = {
    plan: <PlanBanner event={event} options={lapOptions} />,
    aiSummary: <AiSummaryCard event={event} />,
    statistics: (
      <Card
        className={cn('col-span-2', isHalf('statistics') && 'sm:col-span-1')}
      >
        <CardHeader>
          <CardTitle>{m.statistics()}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4">
            <ActivityStatistics event={event} stream={stream} />
          </div>
        </CardContent>
      </Card>
    ),
    strength: event.strengthLog && (
      <StrengthLogCard log={event.strengthLog} className="col-span-2" />
    ),
    map,
    charts: stream && (
      <ActivityStreamsChart
        stream={stream}
        sport={event.sport}
        athleteId={event.athleteId ?? undefined}
        laps={laps}
        onHover={setHover}
      />
    ),
    laps: <LapsCard event={event} options={lapOptions} />,
    zones: stream && <ZonesCard event={event} stream={stream} />,
    decoupling: stream && (
      <DecouplingCard stream={stream} sport={event.sport} />
    ),
    feedback: (
      <>
        {feedbackCard}
        <ActivitySupporterNudge event={event} isMyActivity={isMyActivity} />
      </>
    ),
    records: (
      <>
        {!!event.records?.length && (
          <ActivityRecordsCharts
            records={event.records as ChartRecord[]}
            sport={event.sport}
            athleteId={event.athleteId ?? undefined}
            startDate={new Date(event.startDate)}
          />
        )}
        <ActivityRecordNudge event={event} isMyActivity={isMyActivity} />
      </>
    ),
    // Its athlete or their coaches, the only ones who see it, can fix it
    corrections: stream && present.corrections && (
      <CorrectionsCard event={event} stream={stream} />
    ),
    // Where the numbers come from: last by default, once they are read
    recording: recording && (
      <div className="col-span-2 min-w-0 empty:hidden">{recording}</div>
    ),
    comments: comments && <div className="col-span-2 min-w-0">{comments}</div>,
  };

  const content = isMobile ? (
    <>
      {parts.length > 1 && (
        <Tabs
          value={part}
          onValueChange={(value) => setPart(value as Part)}
          className="sticky top-[calc(var(--safe-top)+var(--top-bar-height))] z-20 col-span-2 -mx-4 bg-background/90 px-4 py-2 backdrop-blur-xl"
          data-activity-sections
        >
          <TabsList
            aria-label={m.activity_sections()}
            className="grid w-full auto-cols-fr grid-flow-col"
          >
            {parts.map(({ id, label }) => (
              <TabsTrigger key={id} value={id} className="px-1">
                <span className="truncate">{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      {(part === 'summary' || part === 'charts') && map}
      {part === 'summary' && (
        <>
          <div className="col-span-2 grid grid-cols-3 gap-2">
            <ActivityStatistics event={event} stream={stream} />
          </div>
          <PlanBanner event={event} options={lapOptions} />
          <AiSummaryCard event={event} />
          {event.strengthLog ? (
            <StrengthLogCard log={event.strengthLog} className="col-span-2" />
          ) : null}
          {feedbackCard}
          <ActivitySupporterNudge event={event} isMyActivity={isMyActivity} />
          <ActivityRecordNudge event={event} isMyActivity={isMyActivity} />
        </>
      )}
      {part === 'charts' && stream && (
        <ActivityStreamsChart
          stream={stream}
          sport={event.sport}
          athleteId={event.athleteId ?? undefined}
          laps={laps}
          onHover={setHover}
        />
      )}
      {part === 'laps' && <LapsCard event={event} options={lapOptions} />}
      {part === 'analysis' && (
        <>
          {stream && <ZonesCard event={event} stream={stream} />}
          {stream && <DecouplingCard stream={stream} sport={event.sport} />}
          {!!event.records?.length && (
            <ActivityRecordsCharts
              records={event.records as ChartRecord[]}
              sport={event.sport}
              athleteId={event.athleteId ?? undefined}
              startDate={new Date(event.startDate)}
            />
          )}
          {conditions && (
            <div className="col-span-2 min-w-0 space-y-4">{conditions}</div>
          )}
          {!!stream?.time?.length && (
            <CorrectionsCard event={event} stream={stream} />
          )}
        </>
      )}
    </>
  ) : arranging ? (
    <ActivityLayoutEditor
      order={order}
      content={blocks}
      onChange={save}
      onReset={reset}
      onDone={() => onArrangingDone?.()}
    />
  ) : (
    <>
      <ActivitySectionNav sections={sections} />
      {shown.map((section) => (
        <Fragment key={section}>
          {anchors[section] && <SectionAnchor id={anchors[section].id} />}
          {blocks[section]}
        </Fragment>
      ))}
    </>
  );

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {/* There before the streams too: added later, it would start the whole
          page again, and drop a section being moved */}
      <ActivityDetailsSelectionProvider
        key={event.eventId}
        fullDomain={fullDomain}
        xAxis={xAxis}
        onXAxisChange={setXAxisChoice}
      >
        {content}
      </ActivityDetailsSelectionProvider>
    </div>
  );
}
