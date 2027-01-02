import { coachKeys } from '@/api/coach/coach.keys';
import { mcpKeys } from '@/api/mcp/mcp.keys';
import { subscriptionKeys } from '@/api/subscription/subscription.keys';
import { weatherKeys } from '@/api/weather/weather.keys';
import {
  MutationOptions,
  QueryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { AthleteAPI } from './athlete.api';
import { athleteKeys } from './athlete.keys';

export const useGetMyAthleteQuery = (
  opt?: QueryOptions<Awaited<ReturnType<typeof AthleteAPI.getMyAthlete>>> & {
    enabled?: boolean;
  },
) =>
  useQuery({
    ...opt,
    queryFn: AthleteAPI.getMyAthlete,
    queryKey: [athleteKeys.getMyAthlete],
  });

export const useGetMyCoachedAthletesQuery = (
  opt?: QueryOptions<
    Awaited<ReturnType<typeof AthleteAPI.getCoachedAthletes>>
  > & { enabled?: boolean },
) =>
  useQuery({
    ...opt,
    queryFn: AthleteAPI.getCoachedAthletes,
    queryKey: [athleteKeys.getCoachedAthletes],
  });

/** Athletes the user sees whose data comes in part from Garmin */
export const useGarminDataQuery = () =>
  useQuery({
    queryFn: AthleteAPI.getGarminData,
    queryKey: [athleteKeys.getGarminData],
    // Changes only when a first Garmin activity or metric arrives
    staleTime: 10 * 60 * 1000,
  });

export const useGetMyCoachesQuery = (
  opt?: QueryOptions<Awaited<ReturnType<typeof AthleteAPI.getMyCoaches>>>,
) =>
  useQuery({
    ...opt,
    queryFn: AthleteAPI.getMyCoaches,
    queryKey: [athleteKeys.getMyCoaches],
  });

export const useInviteCoachMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof AthleteAPI.inviteCoach>>,
    Error,
    Parameters<typeof AthleteAPI.inviteCoach>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: AthleteAPI.inviteCoach,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getMyCoaches],
      });
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getSentCoachInvitations],
      });
    },
  });
};

export const useInviteAthleteMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof AthleteAPI.inviteAthlete>>,
    Error,
    Parameters<typeof AthleteAPI.inviteAthlete>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: AthleteAPI.inviteAthlete,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getCoachedAthletes],
      });
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getSentAthleteInvitations],
      });
      queryClient.invalidateQueries({ queryKey: coachKeys.gettingStarted });
    },
  });
};

export const useInviteAthletesMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof AthleteAPI.inviteAthletes>>,
    Error,
    Parameters<typeof AthleteAPI.inviteAthletes>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: AthleteAPI.inviteAthletes,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getSentAthleteInvitations],
      });
      queryClient.invalidateQueries({ queryKey: coachKeys.gettingStarted });
    },
  });
};

export const useRemoveAthleteMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof AthleteAPI.removeAthlete>>,
    Error,
    Parameters<typeof AthleteAPI.removeAthlete>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: AthleteAPI.removeAthlete,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getCoachedAthletes],
      });
      // The dashboard lists them, and the count sets what the plan allows
      queryClient.invalidateQueries({ queryKey: coachKeys.all });
      queryClient.invalidateQueries({ queryKey: subscriptionKeys.current() });
    },
  });
};

export const useRemoveCoachMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof AthleteAPI.removeCoach>>,
    Error,
    Parameters<typeof AthleteAPI.removeCoach>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: AthleteAPI.removeCoach,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      // Their AI access ended with the coaching
      queryClient.invalidateQueries({ queryKey: mcpKeys.coaches() });
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getMyCoaches],
      });
    },
  });
};

export const useGetAthleteSettingsQuery = (
  athleteId: number,
  enabled?: boolean,
  opt?: QueryOptions<Awaited<ReturnType<typeof AthleteAPI.getAthleteSettings>>>,
) =>
  useQuery({
    ...opt,
    queryFn: () => AthleteAPI.getAthleteSettings(athleteId),
    queryKey: athleteKeys.getAthleteSettings(athleteId),
    enabled: !!athleteId && enabled !== false,
  });

export const useUpdateAthleteSettingsMutation = (
  athleteId: number,
  opt?: MutationOptions<
    Awaited<ReturnType<typeof AthleteAPI.updateAthleteSettings>>,
    Error,
    Parameters<typeof AthleteAPI.updateAthleteSettings>[1]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: (
      body: Parameters<typeof AthleteAPI.updateAthleteSettings>[1],
    ) => AthleteAPI.updateAthleteSettings(athleteId, body),
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: athleteKeys.getAthleteSettings(athleteId),
      });
      // The place and the switch the calendar weather reads live here: the
      // forecast cached for the hour must not outlive the change. Only those
      // two fields move it, so the other settings leave the calendar alone
      if (
        'weatherLocationName' in variables ||
        'weatherLocationEnabled' in variables
      ) {
        queryClient.invalidateQueries({
          queryKey: [weatherKeys.getAthleteWeather],
        });
      }
    },
  });
};

export const useGetPendingInvitationsQuery = (
  { enabled }: { enabled?: boolean },
  opt?: QueryOptions<
    Awaited<ReturnType<typeof AthleteAPI.getPendingInvitations>>
  >,
) =>
  useQuery({
    ...opt,
    queryFn: AthleteAPI.getPendingInvitations,
    queryKey: [athleteKeys.getPendingInvitations],
    enabled: !!enabled,
  });

export const useGetSentAthleteInvitationsQuery = (
  { enabled }: { enabled?: boolean },
  opt?: QueryOptions<
    Awaited<ReturnType<typeof AthleteAPI.getSentAthleteInvitations>>
  >,
) =>
  useQuery({
    ...opt,
    queryFn: AthleteAPI.getSentAthleteInvitations,
    queryKey: [athleteKeys.getSentAthleteInvitations],
    enabled: !!enabled,
  });

export const useGetSentCoachInvitationsQuery = (
  { enabled }: { enabled?: boolean },
  opt?: QueryOptions<
    Awaited<ReturnType<typeof AthleteAPI.getSentCoachInvitations>>
  >,
) =>
  useQuery({
    ...opt,
    queryFn: AthleteAPI.getSentCoachInvitations,
    queryKey: [athleteKeys.getSentCoachInvitations],
    enabled: !!enabled,
  });

export const useAcceptInvitationMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof AthleteAPI.acceptInvitation>>,
    Error,
    Parameters<typeof AthleteAPI.acceptInvitation>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: AthleteAPI.acceptInvitation,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getPendingInvitations],
      });
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getMyCoaches],
      });
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getCoachedAthletes],
      });
    },
  });
};

export const useRejectInvitationMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof AthleteAPI.rejectInvitation>>,
    Error,
    Parameters<typeof AthleteAPI.rejectInvitation>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: AthleteAPI.rejectInvitation,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getPendingInvitations],
      });
    },
  });
};

export const useCancelAthleteInvitationMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof AthleteAPI.cancelAthleteInvitation>>,
    Error,
    Parameters<typeof AthleteAPI.cancelAthleteInvitation>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: AthleteAPI.cancelAthleteInvitation,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getSentAthleteInvitations],
      });
    },
  });
};

/** Sends an open invitation's email again; the list then shows its date */
export const useResendAthleteInvitationMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: AthleteAPI.resendAthleteInvitation,
    onSettled: () =>
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getSentAthleteInvitations],
      }),
  });
};

export const useCancelCoachInvitationMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof AthleteAPI.cancelCoachInvitation>>,
    Error,
    Parameters<typeof AthleteAPI.cancelCoachInvitation>[0]
  >,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn: AthleteAPI.cancelCoachInvitation,
    onSuccess: (data, variables, onMutateResult, context) => {
      if (opt?.onSuccess)
        opt.onSuccess(data, variables, onMutateResult, context);
      queryClient.invalidateQueries({
        queryKey: [athleteKeys.getSentCoachInvitations],
      });
    },
  });
};
