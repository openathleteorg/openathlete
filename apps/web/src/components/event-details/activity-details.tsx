import { useGetMyAthleteQuery } from '@/api/athlete';
import {
  useGetEventNormalizationQuery,
  useGetEventStreamQuery,
  useGetEventWeatherQuery,
} from '@/api/event';
import { useIsMobile } from '@/hooks/use-mobile';
import { m } from '@/paraglide/messages';
import { LayoutList } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { ActivityEvent } from '@openathlete/shared';

import { CompareActivityButton } from '../activity-analysis/compare-activity-button';
import { ActivityFeedbackOverlay } from '../activity-feedback/activity-feedback-overlay';
import { Button } from '../ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { ActivityDownloadButtons } from './activity-download-buttons';
import { ActivityNormalizationCard } from './activity-normalization-card';
import { ActivityRecordingMetadata } from './activity-recording-metadata';
import {
  ACTIVITY_STREAM_KEYS,
  ACTIVITY_STREAM_RESOLUTION,
} from './activity-stream-keys';
import { ActivityDetailsOverviewTab } from './tabs/activity-details-overview-tab';
import { ActivityDetailsWeatherTab } from './tabs/activity-details-weather-tab';

interface P {
  event: ActivityEvent;
  /** The conversation about it, which the user may place among the rest */
  comments?: ReactNode;
}

export function ActivityDetails({ event, comments }: P) {
  const { data: athlete } = useGetMyAthleteQuery();
  // The post-activity questions open on request, never in front of the data
  const [feedbackMode, setFeedbackMode] = useState<'answer' | 'edit' | null>(
    null,
  );
  const [tab, setTab] = useState('overview');
  const [arranging, setArranging] = useState(false);
  // The list closes with its "Done" button: the keyboard goes back to the
  // button that opened it
  const arrangeRef = useRef<HTMLButtonElement>(null);
  const wasArranging = useRef(false);
  useEffect(() => {
    if (wasArranging.current && !arranging) arrangeRef.current?.focus();
    wasArranging.current = arranging;
  }, [arranging]);
  const isMyActivity = athlete?.athleteId === event.athleteId;
  const { data: stream } = useGetEventStreamQuery(
    event.eventId,
    ACTIVITY_STREAM_RESOLUTION,
    ACTIVITY_STREAM_KEYS,
  );
  const { data: weather } = useGetEventWeatherQuery(event.eventId, {
    retry: 1,
  });
  const { data: normalization } = useGetEventNormalizationQuery(event.eventId);
  // What slowed the athlete down, or helped: weather and normalisation
  const hasConditions = !!weather || !!normalization?.factors.length;
  const isMobile = useIsMobile();
  const conditions = hasConditions && (
    <>
      <ActivityNormalizationCard event={event} />
      {weather && <ActivityDetailsWeatherTab data={weather} stream={stream} />}
    </>
  );
  // Last by default: where the numbers come from, once they are read
  const recording = <ActivityRecordingMetadata event={event} />;
  // A phone has its own tabs, with these two under them; elsewhere they are
  // sections like the others
  const overview = (
    <>
      <ActivityDetailsOverviewTab
        event={event}
        stream={stream}
        conditions={isMobile && conditions}
        recording={!isMobile && recording}
        comments={!isMobile && comments}
        arranging={arranging}
        onArrangingDone={() => setArranging(false)}
        isMyActivity={isMyActivity}
        onAnswerFeedback={() => setFeedbackMode('answer')}
        onEditFeedback={() => setFeedbackMode('edit')}
        onReopenFeedback={() => setFeedbackMode('edit')}
      />
      {isMobile && recording}
      {isMobile && comments}
    </>
  );

  return (
    <>
      {isMyActivity && feedbackMode && (
        <ActivityFeedbackOverlay
          event={event}
          onSkip={() => setFeedbackMode(null)}
          isEditMode={feedbackMode === 'edit'}
          skipIntroScreen
        />
      )}
      {isMyActivity && feedbackMode && comments}

      {!(isMyActivity && feedbackMode) && isMobile && overview}
      {!(isMyActivity && feedbackMode) && !isMobile && (
        <Tabs
          value={tab}
          onValueChange={setTab}
          className="flex flex-col gap-4"
        >
          {/* Comparing and the track's download sit here, not in the title:
            both the calendar dialog and the activity page show these details */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {hasConditions && (
              <TabsList>
                <TabsTrigger value="overview">{m.overview()}</TabsTrigger>
                <TabsTrigger value="conditions">
                  {m.activity_conditions()}
                </TabsTrigger>
              </TabsList>
            )}
            <div className="ml-auto flex flex-wrap justify-end gap-2">
              {tab === 'overview' && !arranging && (
                <Button
                  ref={arrangeRef}
                  variant="outline"
                  size="sm"
                  onClick={() => setArranging(true)}
                  data-arrange-activity
                >
                  <LayoutList />
                  {m.activity_layout_arrange()}
                </Button>
              )}
              <CompareActivityButton event={event} />
              <ActivityDownloadButtons event={event} />
            </div>
          </div>
          <TabsContent value="overview">{overview}</TabsContent>
          {hasConditions && (
            <TabsContent value="conditions" className="space-y-4">
              {conditions}
              {comments}
            </TabsContent>
          )}
        </Tabs>
      )}
    </>
  );
}
