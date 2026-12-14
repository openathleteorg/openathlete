const DAY = 24 * 3_600_000;

/** How long the link of an invitation works after its last email */
export const INVITATION_VALID_DAYS = 7;
/** Days after the invitation when its two reminders leave; then nothing */
export const REMINDER_DAYS = [3, 7] as const;
/** A late first reminder is never followed by the second the next day */
const MIN_GAP_DAYS = 2;
/**
 * Invitations already older than the last reminder day when reminders
 * started get one, on a day of their own among this many: they do not all
 * leave at once.
 */
export const BACKLOG_SPREAD_DAYS = 5;

export interface ReminderState {
  athleteInvitationId: number;
  createdAt: Date;
  reminderCount: number;
  remindedAt: Date | null;
}

/** Whether the link of the invitation has stopped working */
export const invitationExpired = (
  invitation: Pick<ReminderState, 'createdAt' | 'remindedAt'>,
  now: Date,
) =>
  now.getTime() - (invitation.remindedAt ?? invitation.createdAt).getTime() >
  INVITATION_VALID_DAYS * DAY;

/**
 * The reminder due now, as the count the invitation then holds: 1, or 2 for
 * the last one. Null when none is due.
 */
export function dueInvitationReminder(
  invitation: ReminderState,
  now: Date,
): 1 | 2 | null {
  const [first, last] = REMINDER_DAYS;
  const age = now.getTime() - invitation.createdAt.getTime();

  if (invitation.reminderCount === 0) {
    if (age < first * DAY) return null;
    if (age <= last * DAY) return 1;
    // Never reminded and past the last day: its one reminder, on its day.
    // Whole days of age turn at the hour the invitation was sent
    return Math.floor(age / DAY) % BACKLOG_SPREAD_DAYS ===
      invitation.athleteInvitationId % BACKLOG_SPREAD_DAYS
      ? 2
      : null;
  }
  if (invitation.reminderCount === 1 && invitation.remindedAt) {
    const sinceFirst = now.getTime() - invitation.remindedAt.getTime();
    return age >= last * DAY && sinceFirst >= MIN_GAP_DAYS * DAY ? 2 : null;
  }
  return null;
}
