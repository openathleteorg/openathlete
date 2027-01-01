import {
  MutationOptions,
  QueryKey,
  QueryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { Event, EventTemplate } from '@openathlete/shared';

import { eventTemplateFolderKeys } from '../event-template-folder/event-template-folder.keys';
import { eventKeys } from '../event/event.keys';
import {
  eventListsFor,
  insertEventInLists,
  ownAthleteId,
} from '../event/events.cache';
import { invalidateTrainingLoadQueries } from '../training-load/training-load.keys';
import { EventTemplateAPI } from './event-template.api';
import { eventTemplateKeys } from './event-template.keys';

// Extended mutation parameters that include template for optimistic updates
type UseEventTemplateMutationVariables = Parameters<
  typeof EventTemplateAPI.useEventTemplate
>[0] & {
  template?: EventTemplate;
};

export const useCreateEventTemplateMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof EventTemplateAPI.createEventTemplate>>,
    Error,
    Parameters<typeof EventTemplateAPI.createEventTemplate>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: EventTemplateAPI.createEventTemplate,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [eventTemplateKeys.getMyEventTemplates],
      });
    },
  });
};

export const useGetMyEventTemplatesQuery = (
  search?: string,
  opt?: QueryOptions<
    Awaited<ReturnType<typeof EventTemplateAPI.getMyEventTemplates>>
  >,
  /** A club's library; the user's own when null */
  clubId: number | null = null,
) =>
  useQuery({
    ...opt,
    queryFn: () => EventTemplateAPI.getMyEventTemplates(search, clubId),
    queryKey: [eventTemplateKeys.getMyEventTemplates, search, clubId],
  });

export const useUpdateEventTemplateMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof EventTemplateAPI.updateEventTemplate>>,
    Error,
    Parameters<typeof EventTemplateAPI.updateEventTemplate>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: EventTemplateAPI.updateEventTemplate,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [eventTemplateKeys.getMyEventTemplates],
      });
    },
  });
};

export const useDeleteEventTemplateMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof EventTemplateAPI.deleteEventTemplate>>,
    Error,
    Parameters<typeof EventTemplateAPI.deleteEventTemplate>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: EventTemplateAPI.deleteEventTemplate,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [eventTemplateKeys.getMyEventTemplates],
      });
      queryClient.invalidateQueries({
        queryKey: [eventTemplateFolderKeys.getMyFolders],
      });
    },
  });
};

type UseEventTemplateContext = {
  previousQueries: Map<QueryKey, unknown>;
  tempId: number;
};

export const useUseEventTemplateMutation = (
  opt?: MutationOptions<
    Event,
    Error,
    UseEventTemplateMutationVariables,
    UseEventTemplateContext
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation<
    Event,
    Error,
    UseEventTemplateMutationVariables,
    UseEventTemplateContext
  >({
    ...opt,
    mutationFn: ({ template: _template, ...rest }) =>
      // eslint-disable-next-line react-hooks/rules-of-hooks
      EventTemplateAPI.useEventTemplate(rest),
    onMutate: async (variables) => {
      const previousQueries = new Map<QueryKey, unknown>();
      // Generate a temporary negative ID
      const tempId = -(Math.abs(Date.now()) % 1000000);

      // Create optimistic event from template if available
      if (variables.template?.event) {
        const templateEvent = variables.template.event;
        const optimisticEvent: Event = {
          ...templateEvent,
          eventId: tempId,
          startDate: new Date(variables.body.startDate),
          endDate: new Date(variables.body.endDate),
          athleteId:
            variables.body.athleteId ?? ownAthleteId(queryClient) ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };

        const lists = eventListsFor(queryClient, optimisticEvent);
        await queryClient.cancelQueries(lists);
        queryClient.getQueriesData(lists).forEach(([key, data]) => {
          previousQueries.set(key, data);
        });
        insertEventInLists(queryClient, optimisticEvent);
      }

      return { previousQueries, tempId };
    },
    onError: (error, variables, context, mutationContext) => {
      // Rollback on error - restore all previous query states
      if (context?.previousQueries) {
        context.previousQueries.forEach((data, queryKey) => {
          queryClient.setQueryData(queryKey, data);
        });
      }
      opt?.onError?.(error, variables, context, mutationContext);
    },
    onSuccess: (data, variables, context, _unused) => {
      insertEventInLists(queryClient, data, context?.tempId);

      // Also set the individual event query
      queryClient.setQueryData<Event>([eventKeys.getEvent, data.eventId], data);

      opt?.onSuccess?.(data, variables, context, _unused);

      // Don't invalidate immediately - the cache already has the real data
      // from setQueriesData. Let the natural staleTime handle eventual sync.
      invalidateTrainingLoadQueries(queryClient);
    },
  });
};
