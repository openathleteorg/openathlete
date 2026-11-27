import { m } from '@/paraglide/messages';
import { toast } from 'sonner';

import { ClubDetailDto, clubHasRoom } from '@openathlete/shared';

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
    !clubHasRoom(capacity.plan, 'athlete', capacity.athletes) ||
    !clubHasRoom(capacity.plan, 'staff', capacity.staff)
  );
}
