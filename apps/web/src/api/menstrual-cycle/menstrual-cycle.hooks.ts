import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { MenstrualCycleAPI } from './menstrual-cycle.api';
import { menstrualCycleKeys } from './menstrual-cycle.keys';

const settingsKey = [menstrualCycleKeys.getSettings];
const sharesKey = [menstrualCycleKeys.getShares];
const cycleKey = [menstrualCycleKeys.getCycle];

/** The signed-in athlete's own settings: for users with an athlete only */
export const useMenstrualSettingsQuery = (enabled = true) =>
  useQuery({
    enabled,
    queryKey: settingsKey,
    queryFn: () => MenstrualCycleAPI.getSettings(),
  });

/**
 * The athlete's periods, and what they noted on `day` (YYYY-MM-DD). Only
 * while the tracking is on: the API refuses otherwise.
 */
export const useMenstrualCycleQuery = (day: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: [...cycleKey, day],
    queryFn: () => MenstrualCycleAPI.getCycle(day),
  });

export const useMenstrualSharesQuery = (enabled = true) =>
  useQuery({
    enabled,
    queryKey: sharesKey,
    queryFn: () => MenstrualCycleAPI.getShares(),
  });

export const useUpdateMenstrualSettingsMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: MenstrualCycleAPI.updateSettings,
    onSuccess: (settings) => {
      queryClient.setQueryData(settingsKey, settings);
      // Turned off, the data leaves this device's memory too
      if (!settings.enabled) queryClient.removeQueries({ queryKey: cycleKey });
    },
  });
};

/** A change to the periods or the notes, which every open view then shows */
const useLogMutation = <TVariables, TResult>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all([
        // 'all': queries are not fetched again on mount, so a calendar that
        // is not on screen would keep showing the old days
        queryClient.invalidateQueries({
          queryKey: cycleKey,
          refetchType: 'all',
        }),
        // Whether there is anything to delete may have changed
        queryClient.invalidateQueries({
          queryKey: settingsKey,
          refetchType: 'all',
        }),
      ]),
  });
};

export const useCreateMenstrualPeriodMutation = () =>
  useLogMutation(MenstrualCycleAPI.createPeriod);
export const useUpdateMenstrualPeriodMutation = () =>
  useLogMutation(MenstrualCycleAPI.updatePeriod);
export const useDeleteMenstrualPeriodMutation = () =>
  useLogMutation(MenstrualCycleAPI.deletePeriod);
export const useSaveMenstrualDayLogMutation = () =>
  useLogMutation(MenstrualCycleAPI.saveDayLog);
export const useDeleteMenstrualDayLogMutation = () =>
  useLogMutation(MenstrualCycleAPI.deleteDayLog);

export const useUnshareMenstrualCycleMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: MenstrualCycleAPI.unshare,
    onSuccess: (shares) => queryClient.setQueryData(sharesKey, shares),
  });
};

export const useDeleteMenstrualDataMutation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: MenstrualCycleAPI.deleteAll,
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: cycleKey });
      queryClient.setQueryData(sharesKey, []);
      return queryClient.invalidateQueries({
        queryKey: settingsKey,
        refetchType: 'all',
      });
    },
  });
};
