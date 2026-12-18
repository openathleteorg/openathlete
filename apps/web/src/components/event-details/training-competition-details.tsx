import {
  useSessionDoneMutation,
  useSetRelatedActivityMutation,
  useUnsetRelatedActivityMutation,
} from '@/api/event';
import { SessionExplanation } from '@/components/ai-insight/session-explanation';
import { TrainingObjectives } from '@/components/training-objectives';
import { useUnits } from '@/hooks/use-units';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { playerPath, worldPath } from '@/routes/paths';
import { getDateLocale } from '@/utils/locales';
import { useWorldEntry } from '@/world/brand/use-world-entry';
import { WorldPortal } from '@/world/brand/world-portal';
import { isRideableSession, isWorldAvailable } from '@/world/can-ride';
import { CircleCheck, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import {
  CompetitionEvent,
  EVENT_TYPE,
  type Event,
  TrainingEvent,
  type WorkoutStepDto,
  normalizeWorkoutForCreate,
} from '@openathlete/shared';

import { useCalendarContext } from '../calendar/hooks/use-calendar-context';
import { isMarkedDone } from '../calendar/utils/compliance';
import { formatCompactDuration } from '../calendar/utils/week-summary';
import {
  DistanceStat,
  DurationStat,
  ElevationStat,
  EstimatedLoadStat,
} from '../numeric-stats';
import { canPlay } from '../player/can-play';
import { SelectEvent } from '../select-event';
import { StrengthSessionView } from '../strength/strength-session-view';
import { isStrengthSport } from '../strength/strength-sports';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { WorkoutGraph, WorkoutSummary } from '../workout';
import {
  activityLinkCandidates,
  isSameLocalDay,
} from './activity-link-candidates';
import { CompetitionInfo } from './competition-info';
import { MarkDoneDialog } from './mark-done-dialog';
import { WorkoutZwoDownload } from './workout-zwo-download';

interface P {
  event: CompetitionEvent | TrainingEvent;
}

export function TrainingCompetitionDetails({ event }: P) {
  const world = useWorldEntry();
  const units = useUnits();
  const setRelatedActivityMutation = useSetRelatedActivityMutation();
  const unsetRelatedActivityMutation = useUnsetRelatedActivityMutation();
  const sessionDoneMutation = useSessionDoneMutation();
  const [markingDone, setMarkingDone] = useState(false);
  const { events, openEventDetails } = useCalendarContext();
  const { sameDay, nearby } = useMemo(
    () => activityLinkCandidates(event, events),
    [event, events],
  );
  const linking =
    unsetRelatedActivityMutation.isPending ||
    setRelatedActivityMutation.isPending;
  const link = (activityId: number) =>
    setRelatedActivityMutation.mutate({ eventId: event.eventId, activityId });
  // Time on the session's day, date and time otherwise; then the distance.
  const activityRow = (activity: Event) => {
    const start = new Date(activity.startDate);
    const locale = getDateLocale(getLocale());
    const when = isSameLocalDay(start, new Date(event.startDate))
      ? start.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
      : start.toLocaleString(locale, {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        });
    const distance =
      activity.type === EVENT_TYPE.ACTIVITY && activity.distance > 0
        ? ` · ${units.formatDist(activity.distance)} ${units.distanceUnit}`
        : '';
    return `${activity.name} · ${when}${distance}`;
  };

  const isTraining = event.type === EVENT_TYPE.TRAINING;
  const steps = useMemo(
    () =>
      isTraining && event.workout
        ? normalizeWorkoutForCreate({
            steps: event.workout.steps as unknown as Partial<WorkoutStepDto>[],
          }).steps
        : [],
    [isTraining, event],
  );
  const strength =
    isTraining && isStrengthSport((event as TrainingEvent).sport);
  const rideable =
    isTraining &&
    isRideableSession((event as TrainingEvent).sport, steps.length);
  return (
    <>
      {event.type === EVENT_TYPE.TRAINING && (
        <MarkDoneDialog
          event={event}
          open={markingDone}
          onClose={() => setMarkingDone(false)}
        />
      )}
      <div className="space-y-4">
        {isTraining && <TrainingObjectives objectives={event.objectives} />}
        {isTraining && <WorkoutZwoDownload event={event} />}
        {isTraining && <SessionExplanation eventId={event.eventId} />}
        {rideable && world.open && (
          <WorldPortal
            to={worldPath(event.eventId)}
            meta={m.world_portal_session_meta()}
            available={isWorldAvailable()}
            data-ride-in-world
          />
        )}
        {canPlay(steps) && (
          <Button
            asChild
            size="lg"
            variant={rideable ? 'outline' : 'default'}
            className="h-14 w-full text-base"
            data-play-session
          >
            <Link to={playerPath(event.eventId)}>
              <Play />
              {rideable ? m.player_launch_simple() : m.player_launch()}
            </Link>
          </Button>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{m.details()}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div data-session-start>
                  <div className="text-sm font-semibold">{m.start_date()}</div>
                  <div>
                    {new Date(event.startDate).toLocaleString(
                      getDateLocale(getLocale()),
                      {
                        weekday: 'short',
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      },
                    )}
                  </div>
                </div>
                {event.goalDuration && (
                  <DurationStat
                    label={m.goal_duration()}
                    duration={event.goalDuration}
                  />
                )}
                {event.goalDistance && (
                  <DistanceStat
                    label={m.goal_distance()}
                    distance={event.goalDistance}
                  />
                )}
                {event.goalElevationGain && (
                  <ElevationStat
                    label={m.goal_elevation_gain()}
                    elevation={event.goalElevationGain}
                  />
                )}
                {isTraining &&
                  (event as TrainingEvent).estimatedLoad !== null &&
                  (event as TrainingEvent).estimatedLoad !== undefined && (
                    <EstimatedLoadStat
                      label={m.estimated_training_load()}
                      estimatedLoad={(event as TrainingEvent).estimatedLoad}
                    />
                  )}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{m.related_activity()}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-2">
                {/* Done without a watch: what the athlete said, never as data */}
                {isMarkedDone(event) && (
                  <div className="space-y-1 text-sm" data-session-done>
                    <div className="flex items-center gap-1.5 font-medium">
                      <CircleCheck className="size-4 text-green-600 dark:text-green-400" />
                      {m.session_done_unrecorded()}
                    </div>
                    {(event.doneDuration || event.doneRpe != null) && (
                      <div className="text-muted-foreground tabular-nums">
                        {[
                          event.doneDuration &&
                            formatCompactDuration(event.doneDuration),
                          event.doneRpe != null &&
                            `${m.rpe()} ${Math.round(event.doneRpe * 10)}/10`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                    {event.doneNote && (
                      <p className="whitespace-pre-line">{event.doneNote}</p>
                    )}
                    <div className="flex gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setMarkingDone(true)}
                      >
                        {m.edit()}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        isLoading={sessionDoneMutation.isPending}
                        onClick={() =>
                          sessionDoneMutation.mutate(
                            { eventId: event.eventId, done: null },
                            {
                              onSuccess: () =>
                                toast.success(m.session_unmarked_done()),
                              onError: () =>
                                toast.error(m.session_mark_done_failed()),
                            },
                          )
                        }
                      >
                        {m.session_unmark_done()}
                      </Button>
                    </div>
                  </div>
                )}
                {isTraining &&
                  !event.relatedActivity?.eventId &&
                  !isMarkedDone(event) && (
                    <Button
                      variant="outline"
                      className="w-full"
                      onClick={() => setMarkingDone(true)}
                      data-mark-done
                    >
                      <CircleCheck />
                      {m.session_mark_done()}
                    </Button>
                  )}
                {/* Not linked yet: the same day's activities, one click away. */}
                {!event.relatedActivity?.eventId && sameDay.length > 0 && (
                  <div className="space-y-2" data-link-suggestions>
                    <p className="text-sm text-muted-foreground">
                      {m.related_activity_suggestions()}
                    </p>
                    {sameDay.slice(0, 3).map((activity) => (
                      <Button
                        key={activity.eventId}
                        variant="secondary"
                        className="h-auto min-h-10 w-full justify-between gap-3 whitespace-normal text-left"
                        disabled={linking}
                        onClick={() => link(activity.eventId)}
                      >
                        <span className="min-w-0 break-words">
                          {activityRow(activity)}
                        </span>
                        <span className="shrink-0 text-xs font-medium">
                          {m.related_activity_link()}
                        </span>
                      </Button>
                    ))}
                  </div>
                )}
                <div className="flex flex-col sm:flex-row gap-2">
                  <SelectEvent
                    data={events}
                    value={event.relatedActivity?.eventId}
                    onChange={link}
                    className="flex-1 min-w-0"
                    groups={[
                      {
                        heading: m.related_activity_same_day(),
                        events: sameDay,
                      },
                      { heading: m.related_activity_nearby(), events: nearby },
                    ].filter((group) => group.events.length > 0)}
                    displayRow={(e) => (
                      <div className="min-w-0 truncate">{activityRow(e)}</div>
                    )}
                  />
                  {!!event.relatedActivity?.eventId && (
                    <Button
                      onClick={() => {
                        unsetRelatedActivityMutation.mutate(event.eventId);
                      }}
                      isLoading={linking}
                      className="w-full sm:w-auto flex-shrink-0"
                    >
                      {m.remove()}
                    </Button>
                  )}
                </div>
                {!!event.relatedActivity?.eventId && (
                  <Button
                    onClick={() => {
                      openEventDetails(event.relatedActivity!.eventId);
                    }}
                    variant="outline"
                    className="w-full"
                  >
                    {m.view_activity()}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
        {event.type === EVENT_TYPE.COMPETITION && (
          <CompetitionInfo event={event} />
        )}
        {event.description && (
          <Card>
            <CardHeader>
              <CardTitle>{m.description()}</CardTitle>
            </CardHeader>
            <CardContent>
              {event.description.split('\n').map((part) => (
                <>
                  {part}
                  <br />
                </>
              ))}
            </CardContent>
          </Card>
        )}
        {isTraining && event.workout && event.workout.steps.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>{m.workout()}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {strength ? (
                <StrengthSessionView steps={steps} />
              ) : (
                <>
                  <WorkoutGraph
                    workout={event.workout}
                    sport={(event as TrainingEvent).sport}
                    maxHeight={80}
                    athleteId={event.athleteId ?? undefined}
                  />
                  <WorkoutSummary
                    workout={event.workout}
                    sport={(event as TrainingEvent).sport}
                    athleteId={event.athleteId}
                  />
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
