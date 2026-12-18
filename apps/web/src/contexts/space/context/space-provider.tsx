import { useAuthContext } from '@/contexts/auth';
import { getPath } from '@/routes/paths';
import { CURRENT_SPACE, setItem } from '@/utils/local-storage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { UserRole } from '@openathlete/shared';

import { spaceFor } from '../stored-space';
import { SpaceContextType } from '../types';
import { SpaceContext } from './space-context';

type Props = {
  children: React.ReactNode;
};

export function SpaceProvider({ children }: Props) {
  // Absent in some tests, which render the space without an account
  const { user } = useAuthContext();
  const [currentSpace, setCurrentSpace] = useState<UserRole>(() =>
    spaceFor(user),
  );
  const nav = useNavigate();
  const userId = user?.userId;

  // Another account, or the same one no longer a coach
  useEffect(() => {
    if (!user) return;
    setCurrentSpace(spaceFor(user));
  }, [user]);

  const handleSpaceChange = useCallback(
    (space: UserRole, { stay = false }: { stay?: boolean } = {}) => {
      setCurrentSpace(space);
      setItem(
        CURRENT_SPACE,
        userId === undefined ? space : `${userId}:${space}`,
      );
      if (stay) return;
      if (space === 'COACH') {
        nav(getPath(['dashboard', 'coach']));
      } else {
        nav(getPath(['dashboard', 'calendar']));
      }
    },
    [nav, userId],
  );

  const memoizedValue = useMemo<SpaceContextType>(
    () => ({
      space: currentSpace,
      setSpace: handleSpaceChange,
    }),
    [currentSpace, handleSpaceChange],
  );

  return (
    <SpaceContext.Provider value={memoizedValue}>
      {children}
    </SpaceContext.Provider>
  );
}
