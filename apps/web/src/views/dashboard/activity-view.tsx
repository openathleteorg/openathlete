import { useGetMyAthleteQuery } from '@/api/athlete';
import { useGetEventQuery } from '@/api/event';
import { CompareActivityDialog } from '@/components/activity-analysis/compare-activity-dialog';
import { ActivityValidationAlert } from '@/components/activity-validation-alert';
import { CalendarContext } from '@/components/calendar/contexts/calendar-context';
import { CalendarContextType } from '@/components/calendar/types/calendar-context';
import { CreateEventDialog } from '@/components/create-event-dialog';
import { EventDetails } from '@/components/event-details/event-details';
import { EventHeading } from '@/components/event-details/event-heading';
import { useActivityDownloads } from '@/components/event-details/use-activity-downloads';
import { Button } from '@/components/ui/button';
import { ScreenSkeleton } from '@/components/ui/screen-skeleton';
import { useAppBar } from '@/hooks/use-app-bar';
import { useIsMobile } from '@/hooks/use-mobile';
import { useSetPageActions } from '@/hooks/use-page-actions';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { activityComparePath, getPath } from '@/routes/paths';
import { isCapacitor } from '@/utils/capacitor';
import {
  ArrowLeft,
  Download,
  GitCompareArrows,
  Link as LinkIcon,
  Pencil,
  Share2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { EVENT_TYPE } from '@openathlete/shared';

interface P {
  eventId: number;
}

/** One activity on its own page: what a shared link or a notification opens */
export function ActivityView({ eventId }: P) {
  const navigate = useNavigate();
  const location = useLocation();
  const { data: athlete } = useGetMyAthleteQuery();
  const {
    data: event,
    isPending,
    isError,
  } = useGetEventQuery(eventId, { retry: false });

  // Opened straight from a link, there is no page to go back to
  const goBack = () =>
    location.key === 'default'
      ? navigate(getPath(['dashboard', 'calendar']))
      : navigate(-1);

  const isMobile = useIsMobile();
  const [editing, setEditing] = useState(false);
  // The edit form reads its athlete from the calendar it usually opens in
  const editContext = useMemo(
    () =>
      ({
        athleteId: event?.athleteId,
        events: event ? [event] : [],
      }) as CalendarContextType,
    [event],
  );
  const eventName = event?.name;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success(m.activity_link_copied());
    } catch {
      toast.error(m.activity_link_copy_failed());
    }
  };

  const found = !isError && event?.type === EVENT_TYPE.ACTIVITY;
  const activity =
    found && event.type === EVENT_TYPE.ACTIVITY ? event : undefined;
  const [comparing, setComparing] = useState(false);
  const appBar = useMemo(
    () => ({
      title: eventName,
      back: true,
      trailing: found && (
        <Button
          variant="ghost"
          size="icon"
          className="size-11 shrink-0 rounded-full"
          onClick={() => setEditing(true)}
          aria-label={m.edit()}
          data-activity-edit
        >
          <Pencil className="size-5" />
        </Button>
      ),
    }),
    [eventName, found],
  );
  useAppBar(appBar);
  const downloads = useActivityDownloads(isMobile ? activity : undefined);
  // The array is new at each render, what it offers is not
  const formats = downloads.map((download) => download.format).join();
  const actions = useMemo(
    () =>
      !isMobile || !found
        ? undefined
        : [
            ...(event?.athleteId
              ? [
                  {
                    label: m.activity_compare(),
                    icon: GitCompareArrows,
                    onClick: () => setComparing(true),
                  },
                ]
              : []),
            ...downloads.map(({ label, native, run }) => ({
              label,
              icon: native ? Share2 : Download,
              onClick: run,
            })),
            // A native app's own URL means nothing outside of it
            ...(isCapacitor()
              ? []
              : [
                  {
                    label: m.activity_copy_link(),
                    icon: LinkIcon,
                    onClick: copyLink,
                  },
                ]),
          ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isMobile, found, eventId, event?.athleteId, formats],
  );
  useSetPageActions(actions);

  if (isPending) return <ScreenSkeleton />;

  return (
    <div
      className="mx-auto w-full max-w-6xl space-y-4 p-4 max-md:space-y-3 max-md:pt-1"
      data-activity-page
    >
      {event && found && <title>{event.name}</title>}
      <div className="flex items-start gap-2">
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
        {event && found && (
          <>
            <div className="min-w-0 flex-1 space-y-1 md:pt-2">
              <h1 className="font-semibold">
                <EventHeading event={event} hideName={isMobile} />
              </h1>
              <p className="text-sm text-muted-foreground">
                {new Date(event.startDate).toLocaleString(getLocale(), {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
            </div>
            {!isMobile && (
              <>
                <Button
                  variant="outline"
                  size="icon"
                  className="size-11 shrink-0"
                  onClick={() => setEditing(true)}
                  aria-label={m.edit()}
                  title={m.edit()}
                  data-activity-edit
                >
                  <Pencil className="size-4" />
                </Button>
                {/* A native app's own URL means nothing outside of it */}
                {!isCapacitor() && (
                  <Button
                    variant="outline"
                    size="icon"
                    className="size-11 shrink-0"
                    onClick={copyLink}
                    aria-label={m.activity_copy_link()}
                    title={m.activity_copy_link()}
                  >
                    <LinkIcon className="size-4" />
                  </Button>
                )}
              </>
            )}
          </>
        )}
      </div>
      {event && found ? (
        <>
          {event.athleteId === athlete?.athleteId && (
            <ActivityValidationAlert
              event={event}
              athleteId={athlete?.athleteId}
            />
          )}
          <EventDetails eventId={event.eventId} />
          <CompareActivityDialog
            event={event}
            open={comparing}
            onOpenChange={setComparing}
            onPick={(otherEventId) => {
              setComparing(false);
              navigate(activityComparePath(event.eventId, otherEventId));
            }}
          />
          {/* Mounted when opened: the form starts from the activity as it is */}
          {editing && event.type === EVENT_TYPE.ACTIVITY && (
            <CalendarContext.Provider value={editContext}>
              <CreateEventDialog
                open
                onClose={() => setEditing(false)}
                event={event}
                onDeleted={goBack}
              />
            </CalendarContext.Provider>
          )}
        </>
      ) : (
        <p className="text-muted-foreground" data-activity-not-found>
          {m.activity_not_found()}
        </p>
      )}
    </div>
  );
}
