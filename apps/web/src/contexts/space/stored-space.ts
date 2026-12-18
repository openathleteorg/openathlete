import { CURRENT_SPACE, getItem } from '@/utils/local-storage';

import { UserRole } from '@openathlete/shared';

/**
 * The space remembered on this device, with the account it belongs to:
 * `<userId>:<space>`. A bare space, written before, belongs to whoever
 * signs in next.
 */
function readStored(): { owner: string | null; space: UserRole } | null {
  const stored = getItem(CURRENT_SPACE);
  if (!stored) return null;
  const [owner, space] = stored.includes(':')
    ? stored.split(':', 2)
    : [null, stored];
  return { owner, space: space as UserRole };
}

type SpaceUser = {
  userId: number;
  roles: UserRole[];
  onboardingRoles?: UserRole[];
};

/**
 * Where an account with nothing remembered opens: on its athletes when it
 * signed up as a coach only, on its own training otherwise. Every account
 * holds the COACH role, so what it answered at the onboarding decides.
 */
function defaultSpace(user: SpaceUser | null | undefined): UserRole {
  const declared = user?.onboardingRoles ?? [];
  return user?.roles.includes('COACH') &&
    declared.includes('COACH') &&
    !declared.includes('ATHLETE')
    ? 'COACH'
    : 'ATHLETE';
}

/**
 * The space an account opens in: the one it chose last on this device, as
 * long as it is still a coach. Another account signed in on the same
 * browser never inherits it.
 */
export function spaceFor(user: SpaceUser | null | undefined): UserRole {
  const stored = readStored();
  if (!stored) return defaultSpace(user);
  if (!user) return stored.space;
  if (stored.owner !== null && stored.owner !== String(user.userId)) {
    return defaultSpace(user);
  }
  if (stored.space === 'COACH' && !user.roles.includes('COACH')) {
    return 'ATHLETE';
  }
  return stored.space;
}
