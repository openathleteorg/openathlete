import {
  EventAPI,
  useCreateEventMutation,
  useUpdateEventMutation,
  useUpdateEventSeriesMutation,
} from '@/api/event';
import { useCreateEventTemplateMutation } from '@/api/event-template';
import { eventKeys } from '@/api/event/event.keys';
import { invalidateTrainingLoadQueries } from '@/api/training-load/training-load.keys';
import { toastMissingTargets } from '@/components/missing-targets/toast-missing-targets';
import { m } from '@/paraglide/messages';
import { AnalyticsEvent } from '@/utils/analytics-events';
import { useQueryClient } from '@tanstack/react-query';
import { usePostHog } from 'posthog-js/react';
import { useCallback } from 'react';
import { UseFormHandleSubmit } from 'react-hook-form';
import { toast } from 'sonner';

import type {
  CreateEventDto,
  CreateWorkoutStepDto,
  Event,
  UpdateEventDto,
} from '@openathlete/shared';
import { EVENT_TYPE } from '@openathlete/shared';

import { useCalendarContext } from '../../calendar/hooks/use-calendar-context';
import type { SeriesScope } from '../../calendar/series-scope-dialog';
import { endOfLocalDateInput } from '../../calendar/utils/local-date';
import { noticePeriods } from '../../calendar/utils/period-notice';
import {
  type EventFormValues,
  withEquipmentId,
} from '../utils/event-form-schemas';

type CreateProps = {
  date?: Date;
  type?: EVENT_TYPE;
  prefilledData?: CreateEventDto;
};

type EditProps = {
  event?: Event;
};

type Props = CreateProps | EditProps;

export function useEventFormSubmission(
  props: Props,
  athleteId: number,
  workoutSteps: CreateWorkoutStepDto[],
  onClose: () => void,
  /** Editing a repeated session: asks whether the following ones change too */
  chooseSeriesScope?: () => Promise<SeriesScope | null>,
  onSaved?: (event: Event) => void,
  /**
   * Completes the saved sessions. Awaited in the mutations' own onSuccess: the
   * copies of a repeated session are made after it, so they have it too.
   */
  complete?: (saved: Event[]) => Promise<void>,
) {
  const edit = 'event' in props;
  const create = 'type' in props && 'date' in props;
  const posthog = usePostHog();
  const { cycles } = useCalendarContext();
  const queryClient = useQueryClient();

  const updateSeriesMutation = useUpdateEventSeriesMutation({
    onSuccess: async (updated) => {
      await complete?.(updated);
      toast.success(m.series_updated({ count: updated.length }));
      noticePeriods(updated, cycles);
      onClose();
    },
    onError: (error) => {
      if (!toastMissingTargets(error)) toast.error(m.failed_to_update_event());
    },
  });

  /**
   * Repeats a session just created or saved. The dialog has closed by then,
   * so this talks to the API directly rather than through a component's
   * mutation.
   */
  const repeatSaved = async (
    eventId: Event['eventId'],
    everyWeeks: number,
    until: string,
  ) => {
    try {
      const copies = await EventAPI.repeatEvent(eventId, {
        everyWeeks,
        until: endOfLocalDateInput(until),
      });
      toast.success(m.repeat_done({ count: copies.length }));
      // The form showed the first date only
      noticePeriods(copies, cycles);
    } catch {
      toast.error(m.repeat_failed());
    }
    queryClient.invalidateQueries({ queryKey: [eventKeys.getMyEvents] });
    invalidateTrainingLoadQueries(queryClient);
  };

  /**
   * Updates one occurrence, or it and the following ones, as chosen. A
   * session not in a series yet can be repeated once saved, so the copies
   * take its new content and date.
   */
  const update = async (
    eventId: Event['eventId'],
    body: UpdateEventDto,
    afterSave?: (saved: Event) => void,
  ) => {
    const seriesEvent =
      'event' in props && props.event?.seriesId ? props.event : null;
    const scope =
      seriesEvent && chooseSeriesScope ? await chooseSeriesScope() : 'single';
    if (!scope) return;
    if (scope === 'following') {
      updateSeriesMutation.mutate({ eventId, body });
    } else {
      updateEventMutation.mutate({ eventId, body }, { onSuccess: afterSave });
    }
  };

  const createEventTemplateMutation = useCreateEventTemplateMutation({
    onSuccess: () => {
      posthog?.capture(AnalyticsEvent.event_template_saved, {
        from: 'create_dialog',
      });
      toast.success(m.template_saved_successfully());
    },
    onError: () => {
      toast.error(m.failed_to_save_template());
    },
  });

  const createEventMutation = useCreateEventMutation({
    onSuccess: async (created, variables) => {
      await complete?.([created]);
      posthog?.capture('event_created', { event_type: variables.type });
      toast.success(m.event_created_successfully());
      onSaved?.(created);
      onClose();
    },
    onError: (error) => {
      if (!toastMissingTargets(error)) toast.error(m.failed_to_create_event());
    },
  });

  const updateEventMutation = useUpdateEventMutation({
    onSuccess: async (updated, variables) => {
      await complete?.([updated]);
      posthog?.capture('event_updated', { event_type: variables.body.type });
      toast.success(m.event_updated_successfully());
      onSaved?.(updated);
      onClose();
    },
    onError: (error) => {
      if (!toastMissingTargets(error)) toast.error(m.failed_to_update_event());
    },
  });

  const onSubmit = useCallback(
    (handleSubmit: UseFormHandleSubmit<EventFormValues>) =>
      handleSubmit(
        async (data: EventFormValues) => {
          const {
            saveAsTemplate,
            startDate,
            endDate,
            repeatEveryWeeks,
            repeatUntil,
            ...formData
          } = data;
          const shouldSaveAsTemplate = saveAsTemplate === true;
          const everyWeeks = Number(repeatEveryWeeks ?? 0);
          const repeat = (savedEvent: Event) => {
            if (everyWeeks > 0 && repeatUntil && savedEvent.eventId) {
              void repeatSaved(savedEvent.eventId, everyWeeks, repeatUntil);
            }
          };
          const afterCreate = (createdEvent: Event) => {
            if (shouldSaveAsTemplate && createdEvent.eventId) {
              createEventTemplateMutation.mutate({
                eventId: createdEvent.eventId,
              });
            }
            repeat(createdEvent);
          };
          const eventData = withEquipmentId(formData);

          // Prepare event data, only include dates if they exist
          const baseEventData = {
            ...eventData,
            ...(startDate && { startDate }),
            ...(endDate && { endDate }),
          };

          // For training events, always include workout (even if empty)
          if (data.type === EVENT_TYPE.TRAINING) {
            const eventWithWorkout = {
              ...baseEventData,
              athleteId,
              workout: {
                steps: workoutSteps,
              },
            };

            if (create) {
              createEventMutation.mutate(eventWithWorkout as CreateEventDto, {
                onSuccess: afterCreate,
              });
            } else if (edit && 'event' in props && props.event) {
              await update(
                props.event.eventId,
                eventWithWorkout as UpdateEventDto,
                repeat,
              );
            }
          } else {
            // For non-training events, no workout
            if (create) {
              createEventMutation.mutate(
                {
                  ...(baseEventData as CreateEventDto),
                  athleteId,
                },
                { onSuccess: afterCreate },
              );
            } else if (edit && 'event' in props && props.event) {
              await update(
                props.event.eventId,
                baseEventData as UpdateEventDto,
                repeat,
              );
            }
          }
        },
        (_) => {
          // Form validation failed
        },
      ),
    // update and repeatSaved only use the props and mutations listed here
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      workoutSteps,
      athleteId,
      create,
      edit,
      props,
      createEventMutation,
      updateEventMutation,
      createEventTemplateMutation,
      chooseSeriesScope,
      cycles,
    ],
  );

  return {
    onSubmit,
    isSubmitting:
      createEventMutation.isPending ||
      updateEventMutation.isPending ||
      updateSeriesMutation.isPending,
  };
}
