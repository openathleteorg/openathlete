import { LoadingScreen } from '@/components/loading-screen';
import { OfflineNotice, OfflineScreen } from '@/components/offline-screen';

import { AuthContext } from './auth-context';

type Props = {
  children: React.ReactNode;
};

export function AuthConsumer({ children }: Props) {
  return (
    <AuthContext.Consumer>
      {(auth) =>
        auth.loading ? (
          <LoadingScreen />
        ) : auth.offline && !auth.user ? (
          <OfflineScreen onRetry={auth.initialize} />
        ) : (
          <>
            {auth.offline && <OfflineNotice />}
            {children}
          </>
        )
      }
    </AuthContext.Consumer>
  );
}
