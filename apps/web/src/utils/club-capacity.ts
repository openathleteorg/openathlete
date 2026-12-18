import { m } from '@/paraglide/messages';
import { toast } from 'sonner';

import {
  ClubDetailDto,
  ClubInvitationDto,
  clubHasRoom,
} from '@openathlete/shared';

import { isClubMemberLimit } from './coach-plans';

type Capacity = NonNullable<ClubDetailDto['capacity']>;

/** The toast of a club action the API refused: the limit, or a failure */
export function toastClubError(error: unknown) {
  toast.error(
    isClubMemberLimit(error) ? m.club_limit_toast() : m.club_save_failed(),
  );
}

/** Whether the club has no room left for athletes, or for staff */
export function clubIsFull(capacity: Capacity | null | undefined): boolean {
  if (!capacity) return false;
  return (
    !clubHasRoom(
      capacity.plan,
      'athlete',
      capacity.athletes,
      capacity.maxAthletes,
    ) || !clubHasRoom(capacity.plan, 'staff', capacity.staff)
  );
}

/**
 * Pending invitations the club has no room for: accepting them is refused
 * until a place frees up (they stay valid).
 */
export function blockedInvitations(
  capacity: Capacity | null | undefined,
  invitations: Pick<ClubInvitationDto, 'role'>[] | undefined,
): number {
  if (!capacity || !invitations) return 0;
  const athletesFull = !clubHasRoom(
    capacity.plan,
    'athlete',
    capacity.athletes,
    capacity.maxAthletes,
  );
  const staffFull = !clubHasRoom(capacity.plan, 'staff', capacity.staff);
  return invitations.filter((invitation) =>
    invitation.role === 'ATHLETE' ? athletesFull : staffFull,
  ).length;
}
