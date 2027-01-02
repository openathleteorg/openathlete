import { athleteKeys } from '@/api/athlete/athlete.keys';
import { subscriptionKeys } from '@/api/subscription/subscription.keys';
import {
  MutationOptions,
  QueryOptions,
  UseQueryOptions,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useRef } from 'react';

import { CoachDashboardResponseDto } from '@openathlete/shared';

import { CoachAPI } from './coach.api';
import { coachKeys } from './coach.keys';
import { DEMO_FORM_SETTLED, nextDemoFormWatch } from './demo-form-watch';

export function useCoachDashboardQuery(
  start?: Date,
  end?: Date,
  options?: Partial<UseQueryOptions<CoachDashboardResponseDto>>,
  /** Adds the figures of the period before, to compare */
  comparePrevious = false,
) {
  const startIso = start?.toISOString();
  const endIso = end?.toISOString();
  const demoForm = useRef({ ...DEMO_FORM_SETTLED, at: 0 });
  return useQuery<CoachDashboardResponseDto>({
    queryKey: coachKeys.dashboard(startIso, endIso, comparePrevious),
    queryFn: () => CoachAPI.getDashboard(start, end, comparePrevious),
    staleTime: 60 * 1000,
    refetchInterval: (query) => {
      const state = demoForm.current;
      if (query.state.dataUpdatedAt !== state.at) {
        Object.assign(
          state,
          nextDemoFormWatch(state, query.state.data?.athletes ?? []),
          { at: query.state.dataUpdatedAt },
        );
      }
      return state.pending ? 3000 : false;
    },
    ...options,
  });
}

export const useMonitoringViewQuery = (
  athleteId: number,
  from: string,
  to: string,
  enabled = true,
) =>
  useQuery({
    queryKey: coachKeys.monitoring(athleteId, from, to),
    queryFn: () => CoachAPI.getMonitoring(athleteId, from, to),
    enabled,
  });

export const useStaffReportQuery = (week: string | null) =>
  useQuery({
    queryKey: coachKeys.staffReport(week),
    queryFn: () => CoachAPI.getStaffReport(week ?? undefined),
    // Changing week keeps the page, and the focus on its buttons
    placeholderData: keepPreviousData,
  });

export const useGetPendingInvitationsQuery = (
  { enabled }: { enabled?: boolean },
  opt?: QueryOptions<
    Awaited<ReturnType<typeof CoachAPI.getPendingInvitations>>
  >,
) =>
  useQuery({
    ...opt,
    queryFn: CoachAPI.getPendingInvitations,
    queryKey: coachKeys.getPendingInvitations,
    enabled: !!enabled,
  });

export const useConfirmInvitationEmailMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: CoachAPI.confirmInvitationEmail,
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: coachKeys.getPendingInvitations,
      }),
  });
};

export const useAcceptInvitationMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof CoachAPI.acceptInvitation>>,
    Error,
    Parameters<typeof CoachAPI.acceptInvitation>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: CoachAPI.acceptInvitation,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: coachKeys.getPendingInvitations,
      });
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getCoachedAthletes],
      });
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getMyCoaches],
      });
    },
  });
};

export const useRejectInvitationMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof CoachAPI.rejectInvitation>>,
    Error,
    Parameters<typeof CoachAPI.rejectInvitation>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: CoachAPI.rejectInvitation,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: coachKeys.getPendingInvitations,
      });
    },
  });
};

export const useMetricThresholdsQuery = ({
  enabled = true,
}: { enabled?: boolean } = {}) =>
  useQuery({
    queryKey: coachKeys.thresholds,
    queryFn: CoachAPI.getThresholds,
    enabled,
  });

/** Thresholds change the dashboard's alerts too */
const useThresholdMutation = <TArgs, TResult>(
  mutationFn: (args: TArgs) => Promise<TResult>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: coachKeys.all }),
  });
};

export const useSetThresholdsMutation = () =>
  useThresholdMutation(CoachAPI.setThresholds);

export const useDeleteThresholdMutation = () =>
  useThresholdMutation(CoachAPI.deleteThreshold);

export const useAcknowledgeReadinessMutation = () =>
  useThresholdMutation(CoachAPI.acknowledgeReadiness);

/**
 * Adds or removes the demo athlete: the dashboard, the athlete lists and
 * the coaching rights (the demo counts as an athlete) change.
 */
function useDemoAthleteMutation<T>(mutationFn: () => Promise<T>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: coachKeys.all }),
        queryClient.invalidateQueries({
          queryKey: [athleteKeys.getCoachedAthletes],
        }),
        queryClient.invalidateQueries({ queryKey: subscriptionKeys.current() }),
      ]),
  });
}

export const useAddDemoAthleteMutation = () =>
  useDemoAthleteMutation(CoachAPI.addDemoAthlete);

export const useRemoveDemoAthleteMutation = () =>
  useDemoAthleteMutation(CoachAPI.removeDemoAthlete);

/** Emails an athlete without a watch; the dashboard then says when */
export const useRemindToConnectMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: CoachAPI.remindToConnect,
    onSettled: () => queryClient.invalidateQueries({ queryKey: coachKeys.all }),
  });
};

export const useCoachGettingStartedQuery = ({
  enabled,
}: {
  enabled: boolean;
}) =>
  useQuery({
    queryKey: coachKeys.gettingStarted,
    queryFn: CoachAPI.getGettingStarted,
    enabled,
  });

/** The coach skips a step of their list: it counts as done */
export const useSkipGettingStartedStepMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: CoachAPI.skipGettingStartedStep,
    onSuccess: (steps) =>
      queryClient.setQueryData(coachKeys.gettingStarted, steps),
  });
};
