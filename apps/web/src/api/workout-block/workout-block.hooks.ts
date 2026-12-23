import {
  type MutationOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { WorkoutBlockAPI } from './workout-block.api';
import { workoutBlockKeys } from './workout-block.keys';

export const useWorkoutBlocksQuery = () =>
  useQuery({
    queryKey: [workoutBlockKeys.list],
    queryFn: WorkoutBlockAPI.list,
  });

function useBlockMutation<TArgs, TResult>(
  mutationFn: (args: TArgs) => Promise<TResult>,
  opt?: MutationOptions<TResult, Error, TArgs>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    ...opt,
    mutationFn,
    onSuccess: (...args) => {
      void queryClient.invalidateQueries({ queryKey: [workoutBlockKeys.list] });
      opt?.onSuccess?.(...args);
    },
  });
}

export const useCreateWorkoutBlockMutation = (
  opt?: MutationOptions<
    Awaited<ReturnType<typeof WorkoutBlockAPI.create>>,
    Error,
    Parameters<typeof WorkoutBlockAPI.create>[0]
  >,
) => useBlockMutation(WorkoutBlockAPI.create, opt);

export const useRenameWorkoutBlockMutation = (
  opt?: MutationOptions<
    void,
    Error,
    Parameters<typeof WorkoutBlockAPI.rename>[0]
  >,
) => useBlockMutation(WorkoutBlockAPI.rename, opt);

export const useDeleteWorkoutBlockMutation = (
  opt?: MutationOptions<void, Error, number>,
) => useBlockMutation(WorkoutBlockAPI.remove, opt);
