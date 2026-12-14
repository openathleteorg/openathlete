import {
  BACKLOG_SPREAD_DAYS,
  dueInvitationReminder,
  invitationExpired,
} from './invitation-reminder';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SENT = new Date('2026-12-01T09:30:00Z');
const after = (ms: number) => new Date(SENT.getTime() + ms);

const invitation = (over: object = {}) => ({
  athleteInvitationId: 12,
  createdAt: SENT,
  reminderCount: 0,
  remindedAt: null,
  ...over,
});

describe('dueInvitationReminder', () => {
  it('waits three days for the first reminder', () => {
    expect(dueInvitationReminder(invitation(), after(3 * DAY - 1))).toBeNull();
    expect(dueInvitationReminder(invitation(), after(3 * DAY))).toBe(1);
    expect(dueInvitationReminder(invitation(), after(6 * DAY))).toBe(1);
  });

  it('sends the second and last reminder on the seventh day', () => {
    const reminded = invitation({
      reminderCount: 1,
      remindedAt: after(3 * DAY + HOUR),
    });
    expect(dueInvitationReminder(reminded, after(7 * DAY - 1))).toBeNull();
    expect(dueInvitationReminder(reminded, after(7 * DAY))).toBe(2);
  });

  it('keeps two days between a late first reminder and the last', () => {
    const reminded = invitation({
      reminderCount: 1,
      remindedAt: after(6 * DAY),
    });
    expect(dueInvitationReminder(reminded, after(7 * DAY))).toBeNull();
    expect(dueInvitationReminder(reminded, after(8 * DAY))).toBe(2);
  });

  it('sends nothing after the second reminder', () => {
    const done = invitation({ reminderCount: 2, remindedAt: after(7 * DAY) });
    for (const days of [8, 30, 400]) {
      expect(dueInvitationReminder(done, after(days * DAY))).toBeNull();
    }
  });

  describe('an invitation already older than seven days', () => {
    const dueDays = (id: number, from: number) =>
      Array.from({ length: BACKLOG_SPREAD_DAYS }, (_, i) => from + i).filter(
        (days) =>
          dueInvitationReminder(
            invitation({ athleteInvitationId: id }),
            after(days * DAY + HOUR),
          ) !== null,
      );

    it('gets a single reminder, its last', () => {
      const [day] = dueDays(12, 40);
      expect(dueInvitationReminder(invitation(), after(day * DAY + HOUR))).toBe(
        2,
      );
    });

    it('is due one day out of the spread, whatever its age', () => {
      for (const from of [8, 40, 300]) {
        expect(dueDays(12, from)).toHaveLength(1);
      }
    });

    it('does not leave the same day as its neighbours', () => {
      const days = [10, 11, 12, 13, 14].map((id) => dueDays(id, 40)[0]);
      expect(new Set(days).size).toBe(BACKLOG_SPREAD_DAYS);
    });

    it('leaves at the hour it was sent, not at midnight', () => {
      const [day] = dueDays(12, 40);
      expect(
        dueInvitationReminder(invitation(), after(day * DAY - 1)),
      ).toBeNull();
    });
  });
});

describe('invitationExpired', () => {
  it('counts seven days from the invitation', () => {
    expect(invitationExpired(invitation(), after(7 * DAY))).toBe(false);
    expect(invitationExpired(invitation(), after(7 * DAY + 1))).toBe(true);
  });

  it('counts again from the last reminder', () => {
    const reminded = invitation({ remindedAt: after(7 * DAY) });
    expect(invitationExpired(reminded, after(13 * DAY))).toBe(false);
    expect(invitationExpired(reminded, after(14 * DAY + 1))).toBe(true);
  });
});
