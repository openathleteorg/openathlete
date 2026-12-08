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

/**
 * The space an account opens in: the one it chose last on this device, as
 * long as it is still a coach. Another account signed in on the same
 * browser never inherits it.
 */
export function spaceFor(
  user: { userId: number; roles: UserRole[] } | null | undefined,
): UserRole {
  const stored = readStored();
  if (!stored) return 'ATHLETE';
  if (!user) return stored.space;
  if (stored.owner !== null && stored.owner !== String(user.userId)) {
    return 'ATHLETE';
  }
  if (stored.space === 'COACH' && !user.roles.includes('COACH')) {
    return 'ATHLETE';
  }
  return stored.space;
}
