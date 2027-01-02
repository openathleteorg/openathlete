import { clubJoinPath, joinPath } from '@/routes/paths';

import { readPendingClubJoinToken } from './club-join';
import { readPendingCoachJoinToken } from './coach-join';

/**
 * The page of a join link opened before signing in, if any. It asks the
 * account that signed in to confirm: the link may have been opened by
 * somebody else on this browser.
 */
export function pendingJoinPath(): string | null {
  const coachToken = readPendingCoachJoinToken();
  if (coachToken) return joinPath(coachToken);
  const clubToken = readPendingClubJoinToken();
  return clubToken ? clubJoinPath(clubToken) : null;
}
