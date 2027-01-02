import { useGetMeQuery, useUpdateAccountMutation } from '@/api/user';
import { userKeys } from '@/api/user/user.keys';
import { m } from '@/paraglide/messages';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { toast } from 'sonner';

import {
  ActivityLayoutSection,
  User,
  readActivityLayout,
} from '@openathlete/shared';

/**
 * The order of an activity's sections, saved with the account of whoever looks
 * at it: an athlete and their coach each have their own.
 */
export function useActivityLayout() {
  const queryClient = useQueryClient();
  const { data: me } = useGetMeQuery();
  const { mutate: updateAccount } = useUpdateAccountMutation({
    onError: () => {
      toast.error(m.activity_layout_save_failed());
      // Back to what the server has
      void queryClient.invalidateQueries({ queryKey: [userKeys.getMe] });
    },
  });

  const order = useMemo(
    () => readActivityLayout(me?.activityLayout),
    [me?.activityLayout],
  );

  const save = useCallback(
    (activityLayout: ActivityLayoutSection[]) => {
      queryClient.setQueryData<User>([userKeys.getMe], (old) =>
        old ? { ...old, activityLayout } : old,
      );
      updateAccount({ activityLayout });
    },
    [queryClient, updateAccount],
  );
  // Empty rather than the default order, which may change in a later version
  const reset = useCallback(() => save([]), [save]);

  return { order, save, reset };
}
