import { useInstanceInfoQuery } from '@/api/instance';
import { useAuthContext, useUserRoles } from '@/contexts/auth';
import { runAppleHealthSync } from '@/utils/apple-health';
import { isIOS } from '@/utils/capacitor';
import { App } from '@capacitor/app';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

/**
 * In the iOS app, sends new Apple Health data when the app opens and each
 * time it comes back to the foreground, for an athlete who connected it.
 */
export function AppleHealthSync() {
  const { user } = useAuthContext();
  const roles = useUserRoles();
  const { data: instance } = useInstanceInfoQuery();
  const queryClient = useQueryClient();
  const userId =
    isIOS() && instance?.appleHealth && roles?.includes('ATHLETE')
      ? user?.userId
      : undefined;

  useEffect(() => {
    if (userId === undefined) return;
    // A failure (offline, server down) is retried at the next opening
    const run = () =>
      void runAppleHealthSync(userId, queryClient).catch(() => {});
    run();
    const listener = App.addListener('resume', run);
    return () => {
      void listener.then((handle) => handle.remove());
    };
  }, [userId, queryClient]);

  return null;
}
