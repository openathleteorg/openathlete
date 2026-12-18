import { useGetMeQuery } from '@/api/user';
import { useAuthContext } from '@/contexts/auth';
import { getPath } from '@/routes/paths';
import { rememberReturnTo } from '@/utils/return-to';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

const PLAN_TOKEN_STORAGE_KEY = 'pendingPlanToken';

type Props = {
  children: React.ReactNode;
};

export function AuthGuard({ children }: Props) {
  const navigate = useNavigate();
  const { pathname, search, hash } = useLocation();
  const [searchParams] = useSearchParams();

  const { authenticated } = useAuthContext();
  const { data: user, isLoading } = useGetMeQuery();

  const [checked, setChecked] = useState(false);
  // Signing out here is not asking for this page: whoever signs in next on
  // this tab, maybe another account, is not sent to it
  const wasSignedIn = useRef(authenticated);

  const check = useCallback(() => {
    if (!authenticated) {
      // Brought back here once signed in
      if (!wasSignedIn.current) rememberReturnTo(`${pathname}${search}${hash}`);
      const planToken = searchParams.get('planToken');
      if (planToken) {
        sessionStorage.setItem(PLAN_TOKEN_STORAGE_KEY, planToken);
        navigate(`${getPath(['auth', 'login'])}?planToken=${planToken}`);
      } else {
        navigate(getPath(['auth', 'login']));
      }
      return;
    }

    wasSignedIn.current = true;
    if (isLoading) return;

    if (user) {
      if (
        !user.onboardingCompleted &&
        pathname !== getPath(['dashboard', 'onboarding'])
      ) {
        rememberReturnTo(`${pathname}${search}${hash}`);
        // Nothing shows until the onboarding is the location: the page
        // asked for has redirects of its own (the dashboard root opens the
        // calendar), and the last one to land would win
        setChecked(false);
        navigate(getPath(['dashboard', 'onboarding']));
        return;
      }
      setChecked(true);
      return;
    }

    if (authenticated) {
      setChecked(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated, navigate, user, isLoading]);

  useEffect(() => {
    check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated, user, isLoading]);

  const atOnboarding = pathname === getPath(['dashboard', 'onboarding']);
  useEffect(() => {
    if (atOnboarding && authenticated && user) setChecked(true);
  }, [atOnboarding, authenticated, user]);

  if (!checked) {
    return null;
  }

  return children;
}
