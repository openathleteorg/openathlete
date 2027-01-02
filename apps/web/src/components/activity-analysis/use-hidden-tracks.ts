import { useGetMeQuery, useUpdateAccountMutation } from '@/api/user';
import { userKeys } from '@/api/user/user.keys';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import {
  SPORT_TYPE,
  User,
  readHiddenActivityTracks,
} from '@openathlete/shared';

import { hiddenTracks, toggleTrack } from './hidden-tracks';
import { TrackKey } from './tracks';

/** The tracks the athlete hid, per sport, saved with their account */
export function useHiddenTracks(sport: SPORT_TYPE) {
  const queryClient = useQueryClient();
  const { data: me } = useGetMeQuery();
  const { mutate: updateAccount } = useUpdateAccountMutation();

  const hidden = useMemo(
    () =>
      hiddenTracks(readHiddenActivityTracks(me?.hiddenActivityTracks)[sport]),
    [me?.hiddenActivityTracks, sport],
  );

  const toggle = useCallback(
    (track: TrackKey) => {
      const stored = readHiddenActivityTracks(
        queryClient.getQueryData<User>([userKeys.getMe])?.hiddenActivityTracks,
      );
      const next = {
        ...stored,
        [sport]: toggleTrack(track, stored[sport]),
      };
      queryClient.setQueryData<User>([userKeys.getMe], (old) =>
        old ? { ...old, hiddenActivityTracks: next } : old,
      );
      updateAccount({ hiddenActivityTracks: next });
    },
    [queryClient, sport, updateAccount],
  );

  return { hidden, toggle };
}
