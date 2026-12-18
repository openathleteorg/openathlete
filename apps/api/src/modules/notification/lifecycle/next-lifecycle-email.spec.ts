import {
  LifecycleState,
  coachEmailOptions,
  nextLifecycleEmail,
} from './next-lifecycle-email';

const NOW = new Date('2026-11-10T10:00:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

function state(overrides: Partial<LifecycleState> = {}): LifecycleState {
  return {
    now: NOW,
    localHour: 10,
    localDay: 10,
    // NOW is a Tuesday
    localWeekday: 2,
    createdAt: ago(2 * DAY),
    emailTips: true,
    emailRecap: true,
    emailWeekly: true,
    newsConsent: false,
    billingEnabled: true,
    isSupporter: false,
    isFounder: false,
    providers: [],
    activityCount: 0,
    plannedCount: 0,
    hasUpcomingRace: false,
    previousMonthActivityCount: 0,
    previousMonth: '2026-10',
    termsUpdate: null,
    cancellation: null,
    oncePayment: null,
    supportLetter: null,
    trains: true,
    coach: null,
    platform: null,
    migrationHelp: false,
    sent: [],
    ...overrides,
  };
}

const garmin = (
  overrides: Partial<LifecycleState['providers'][number]> = {},
): LifecycleState['providers'][number] => ({
  providerAccountId: 5,
  status: 'active',
  createdAt: ago(3 * DAY),
  updatedAt: ago(3 * DAY),
  fullImportCompletedAt: ago(3 * DAY),
  disconnectedByUser: false,
  ...overrides,
});

const coachOnly = (
  coach: Partial<NonNullable<LifecycleState['coach']>> = {},
  overrides: Partial<LifecycleState> = {},
) =>
  state({
    trains: false,
    coach: {
      athleteCount: 0,
      teamSize: null,
      tool: null,
      helpRequested: false,
      ...coach,
    },
    ...overrides,
  });

describe('a coach getting started', () => {
  it('shows the three ways in a day after signing up, not before', () => {
    expect(
      nextLifecycleEmail(coachOnly({}, { createdAt: ago(20 * HOUR) })),
    ).toBeNull();
    expect(nextLifecycleEmail(coachOnly())).toEqual({
      kind: 'COACH_START',
      ref: '',
    });
  });

  it('explains how to bring athletes on day 3', () => {
    const started = coachOnly(
      {},
      {
        createdAt: ago(3 * DAY),
        sent: [{ kind: 'COACH_START', ref: '', sentAt: ago(2 * DAY) }],
      },
    );
    expect(nextLifecycleEmail(started)).toEqual({
      kind: 'COACH_INVITE',
      ref: '',
    });
  });

  const day7 = (migrationHelp: boolean) =>
    coachOnly(
      {},
      {
        createdAt: ago(7 * DAY),
        migrationHelp,
        sent: [
          { kind: 'COACH_START', ref: '', sentAt: ago(6 * DAY) },
          { kind: 'COACH_INVITE', ref: '', sentAt: ago(4 * DAY) },
        ],
      },
    );

  it('asks what holds them back on day 7, where someone reads the answer', () => {
    expect(nextLifecycleEmail(day7(true))).toEqual({
      kind: 'COACH_QUESTION',
      ref: '',
    });
    expect(nextLifecycleEmail(day7(false))).toBeNull();
  });

  it('stops at the first athlete linked', () => {
    expect(nextLifecycleEmail(coachOnly({ athleteCount: 1 }))).toBeNull();
    const linked = day7(true);
    linked.coach!.athleteCount = 1;
    expect(nextLifecycleEmail(linked)).toBeNull();
  });

  it('asks a coach who does not train for no watch', () => {
    expect(
      nextLifecycleEmail(
        coachOnly(
          {},
          { sent: [{ kind: 'COACH_START', ref: '', sentAt: ago(1 * DAY) }] },
        ),
      ),
    ).toBeNull();
  });

  it('respects the setting of the tips', () => {
    expect(nextLifecycleEmail(coachOnly({}, { emailTips: false }))).toBeNull();
  });

  describe('what the emails say', () => {
    it('suggests a computer only to those who signed up on a phone', () => {
      expect(coachEmailOptions(coachOnly()).computer).toBe(false);
      expect(
        coachEmailOptions(coachOnly({}, { platform: 'WEB' })).computer,
      ).toBe(false);
      for (const platform of ['MOBILE_WEB', 'IOS', 'ANDROID'] as const) {
        expect(coachEmailOptions(coachOnly({}, { platform })).computer).toBe(
          true,
        );
      }
    });

    it("offers the team's help only where there is one", () => {
      expect(coachEmailOptions(coachOnly())).toMatchObject({
        help: false,
        team: false,
      });
      expect(
        coachEmailOptions(coachOnly({}, { migrationHelp: true })),
      ).toMatchObject({ help: true, team: false });
    });

    it('puts the offer first for a coach with a team', () => {
      const withTeam = coachOnly(
        { teamSize: 'FROM_6_TO_20' },
        { migrationHelp: true },
      );
      expect(coachEmailOptions(withTeam).team).toBe(true);
      withTeam.coach!.teamSize = 'FROM_1_TO_5';
      expect(coachEmailOptions(withTeam).team).toBe(false);
    });

    it('does not offer it again to a coach who already asked', () => {
      expect(
        coachEmailOptions(
          coachOnly(
            { teamSize: 'OVER_20', helpRequested: true },
            { migrationHelp: true },
          ),
        ),
      ).toMatchObject({ help: false, team: false });
    });
  });
});

describe('nextLifecycleEmail', () => {
  it('sends nothing at night', () => {
    expect(nextLifecycleEmail(state({ localHour: 6 }))).toBeNull();
    expect(nextLifecycleEmail(state({ localHour: 22 }))).toBeNull();
  });

  describe('activation', () => {
    it('reminds to connect a watch a day after signing up', () => {
      expect(
        nextLifecycleEmail(state({ createdAt: ago(20 * HOUR) })),
      ).toBeNull();
      expect(nextLifecycleEmail(state())).toEqual({
        kind: 'CONNECT_REMINDER',
        ref: '',
      });
    });

    it('leaves alone accounts older than a week, which never had it', () => {
      expect(nextLifecycleEmail(state({ createdAt: ago(8 * DAY) }))).toBeNull();
    });

    it('asks what got in the way after four days, once reminded', () => {
      const reminded = state({
        createdAt: ago(5 * DAY),
        sent: [{ kind: 'CONNECT_REMINDER', ref: '', sentAt: ago(3 * DAY) }],
      });
      expect(nextLifecycleEmail(reminded)).toEqual({
        kind: 'CONNECT_QUESTION',
        ref: '',
      });
    });

    it('waits two days between two emails', () => {
      const justReminded = state({
        createdAt: ago(5 * DAY),
        sent: [{ kind: 'CONNECT_REMINDER', ref: '', sentAt: ago(DAY) }],
      });
      expect(nextLifecycleEmail(justReminded)).toBeNull();
    });

    it('stops the reminders once a watch is connected', () => {
      expect(
        nextLifecycleEmail(
          state({
            providers: [
              garmin({ fullImportCompletedAt: null, createdAt: ago(HOUR) }),
            ],
          }),
        ),
      ).toBeNull();
    });

    it('tells when the history is in', () => {
      expect(
        nextLifecycleEmail(state({ providers: [garmin()], activityCount: 40 })),
      ).toEqual({ kind: 'IMPORT_DONE', ref: '' });
    });

    it('waits a day for providers without a full import', () => {
      const polar = garmin({
        fullImportCompletedAt: null,
        createdAt: ago(3 * HOUR),
      });
      expect(
        nextLifecycleEmail(state({ providers: [polar], activityCount: 2 })),
      ).toBeNull();
      expect(
        nextLifecycleEmail(
          state({
            providers: [{ ...polar, createdAt: ago(DAY) }],
            activityCount: 2,
          }),
        ),
      ).toEqual({ kind: 'IMPORT_DONE', ref: '' });
    });

    it('suggests planning a week later, unless something is planned', () => {
      const imported = {
        providers: [garmin()],
        activityCount: 40,
        createdAt: ago(10 * DAY),
        sent: [{ kind: 'IMPORT_DONE' as const, ref: '', sentAt: ago(8 * DAY) }],
      };
      expect(nextLifecycleEmail(state(imported))).toEqual({
        kind: 'PLAN_NUDGE',
        ref: '',
      });
      expect(
        nextLifecycleEmail(state({ ...imported, plannedCount: 1 })),
      ).toBeNull();
      expect(
        nextLifecycleEmail(state({ ...imported, hasUpcomingRace: true })),
      ).toBeNull();
    });

    it('sends no tips to those who turned them off', () => {
      expect(nextLifecycleEmail(state({ emailTips: false }))).toBeNull();
    });
  });

  describe('a Garmin connection to make again', () => {
    const former = garmin({ needsReconnect: true });

    it('asks for it whatever the lists and the spacing', () => {
      expect(
        nextLifecycleEmail(
          state({
            createdAt: ago(90 * DAY),
            emailTips: false,
            emailRecap: false,
            emailWeekly: false,
            providers: [former],
            sent: [
              { kind: 'MONTHLY_RECAP', ref: '2026-10', sentAt: ago(HOUR) },
            ],
          }),
        ),
      ).toEqual({ kind: 'GARMIN_RECONNECT', ref: '5' });
    });

    it('asks once per connection, and never once it is made again', () => {
      expect(
        nextLifecycleEmail(
          state({
            createdAt: ago(90 * DAY),
            emailTips: false,
            providers: [former],
            sent: [
              { kind: 'GARMIN_RECONNECT', ref: '5', sentAt: ago(3 * DAY) },
            ],
          }),
        ),
      ).toBeNull();
      expect(
        nextLifecycleEmail(
          state({
            createdAt: ago(90 * DAY),
            emailTips: false,
            providers: [garmin()],
          }),
        ),
      ).toBeNull();
    });

    it('leaves a connection that already stopped alone', () => {
      expect(
        nextLifecycleEmail(
          state({
            createdAt: ago(90 * DAY),
            emailTips: false,
            providers: [{ ...former, status: 'revoked' }],
          }),
        ),
      ).toBeNull();
    });
  });

  describe('lost connection', () => {
    const lost = garmin({ status: 'revoked', updatedAt: ago(HOUR) });

    it('says when the sync stopped, even right after another email', () => {
      expect(
        nextLifecycleEmail(
          state({
            createdAt: ago(90 * DAY),
            providers: [lost],
            sent: [
              { kind: 'MONTHLY_RECAP', ref: '2026-10', sentAt: ago(HOUR) },
            ],
          }),
        ),
      ).toEqual({ kind: 'CONNECTION_LOST', ref: '5' });
    });

    it('stays quiet when the user disconnected it, or another one works', () => {
      expect(
        nextLifecycleEmail(
          state({
            createdAt: ago(90 * DAY),
            providers: [{ ...lost, disconnectedByUser: true }],
          }),
        ),
      ).toBeNull();
      expect(
        nextLifecycleEmail(
          state({
            createdAt: ago(90 * DAY),
            providers: [lost, garmin({ providerAccountId: 6 })],
            sent: [{ kind: 'IMPORT_DONE', ref: '', sentAt: ago(80 * DAY) }],
            plannedCount: 3,
          }),
        ),
      ).toBeNull();
    });

    it('says it once per connection', () => {
      expect(
        nextLifecycleEmail(
          state({
            createdAt: ago(90 * DAY),
            providers: [lost],
            sent: [{ kind: 'CONNECTION_LOST', ref: '5', sentAt: ago(3 * DAY) }],
          }),
        ),
      ).toBeNull();
    });
  });

  describe('monthly recap', () => {
    const regular = {
      createdAt: ago(200 * DAY),
      providers: [garmin({ createdAt: ago(200 * DAY) })],
      activityCount: 300,
      plannedCount: 10,
      previousMonthActivityCount: 12,
      localDay: 2,
    };

    it('recaps the past month during the first week', () => {
      expect(nextLifecycleEmail(state(regular))).toEqual({
        kind: 'MONTHLY_RECAP',
        ref: '2026-10',
      });
      expect(nextLifecycleEmail(state({ ...regular, localDay: 8 }))).toBeNull();
    });

    it('never falls on the day of the Monday email, nor the day after', () => {
      const monday = { ...regular, localDay: 2, localWeekday: 1 };
      expect(nextLifecycleEmail(state(monday))).toBeNull();
      // Without the Monday email, Monday is as good a day as any
      expect(
        nextLifecycleEmail(state({ ...monday, emailWeekly: false })),
      ).toEqual({ kind: 'MONTHLY_RECAP', ref: '2026-10' });

      const weekly = {
        kind: 'WEEKLY_RECAP' as const,
        ref: '2026-11-09',
        sentAt: ago(DAY + 3 * HOUR),
      };
      // Tuesday: the spacing holds it back
      expect(
        nextLifecycleEmail(
          state({ ...regular, localDay: 3, localWeekday: 2, sent: [weekly] }),
        ),
      ).toBeNull();
      // Wednesday, still in the first week: it goes
      expect(
        nextLifecycleEmail(
          state({
            ...regular,
            now: new Date(NOW.getTime() + DAY),
            localDay: 4,
            localWeekday: 3,
            sent: [weekly],
          }),
        ),
      ).toEqual({ kind: 'MONTHLY_RECAP', ref: '2026-10' });
    });

    it('skips quiet months, months already recapped, and those who opted out', () => {
      expect(
        nextLifecycleEmail(
          state({ ...regular, previousMonthActivityCount: 3 }),
        ),
      ).toBeNull();
      expect(
        nextLifecycleEmail(
          state({
            ...regular,
            sent: [
              { kind: 'MONTHLY_RECAP', ref: '2026-10', sentAt: ago(3 * DAY) },
            ],
          }),
        ),
      ).toBeNull();
      expect(
        nextLifecycleEmail(state({ ...regular, emailRecap: false })),
      ).toBeNull();
    });
  });

  describe('Supporter', () => {
    const settled = {
      createdAt: ago(60 * DAY),
      providers: [garmin({ createdAt: ago(40 * DAY) })],
      activityCount: 25,
      plannedCount: 4,
      newsConsent: true,
    };

    it('asks once, a month after the first sync, those who agreed to news', () => {
      expect(nextLifecycleEmail(state(settled))).toEqual({
        kind: 'SUPPORTER_ASK',
        ref: '',
      });
      expect(
        nextLifecycleEmail(
          state({
            ...settled,
            sent: [{ kind: 'SUPPORTER_ASK', ref: '', sentAt: ago(30 * DAY) }],
          }),
        ),
      ).toBeNull();
    });

    it('never asks without consent, billing, enough use, or when already Supporter', () => {
      expect(
        nextLifecycleEmail(state({ ...settled, newsConsent: false })),
      ).toBeNull();
      expect(
        nextLifecycleEmail(state({ ...settled, billingEnabled: false })),
      ).toBeNull();
      expect(
        nextLifecycleEmail(state({ ...settled, activityCount: 19 })),
      ).toBeNull();
      expect(
        nextLifecycleEmail(state({ ...settled, isSupporter: true })),
      ).toBeNull();
      expect(
        nextLifecycleEmail(
          state({
            ...settled,
            providers: [garmin({ createdAt: ago(20 * DAY) })],
          }),
        ),
      ).toBeNull();
    });

    it('asks a Supporter who cancelled why, once', () => {
      const cancellation = { subscriptionId: 9, at: ago(DAY) };
      expect(
        nextLifecycleEmail(
          state({ ...settled, newsConsent: false, cancellation }),
        ),
      ).toEqual({ kind: 'SUPPORTER_CANCELLED', ref: '9' });
      expect(
        nextLifecycleEmail(
          state({
            ...settled,
            newsConsent: false,
            cancellation,
            sent: [
              { kind: 'SUPPORTER_CANCELLED', ref: '9', sentAt: ago(HOUR) },
            ],
          }),
        ),
      ).toBeNull();
    });
  });

  describe('founder announcement', () => {
    it('tells each running founder once, without asking for news consent', () => {
      const founder = state({
        isSupporter: true,
        isFounder: true,
        sent: [{ kind: 'IMPORT_DONE', ref: '', sentAt: ago(HOUR) }],
      });

      expect(nextLifecycleEmail(founder)).toEqual({
        kind: 'FOUNDER_ANNOUNCEMENT',
        ref: '',
      });
      expect(
        nextLifecycleEmail({
          ...founder,
          sent: [
            ...founder.sent,
            { kind: 'FOUNDER_ANNOUNCEMENT', ref: '', sentAt: ago(HOUR) },
          ],
        }),
      ).toBeNull();
    });

    it('skips founders on their way out, and instances that sell nothing', () => {
      const quiet = { emailTips: false, emailRecap: false };
      expect(
        nextLifecycleEmail(
          state({ ...quiet, isSupporter: false, isFounder: true }),
        ),
      ).toBeNull();
      expect(
        nextLifecycleEmail(
          state({
            ...quiet,
            isSupporter: true,
            isFounder: true,
            billingEnabled: false,
          }),
        ),
      ).toBeNull();
    });

    it('waits for daytime like the others', () => {
      expect(
        nextLifecycleEmail(
          state({ isSupporter: true, isFounder: true, localHour: 23 }),
        ),
      ).toBeNull();
    });
  });
});

describe('a new version of the terms of sale', () => {
  const quiet = { emailTips: false, emailRecap: false };
  const subscriber = state({
    ...quiet,
    isSupporter: true,
    termsUpdate: '2026-11-27',
    // An email went out an hour ago: the notice does not wait for the spacing
    sent: [{ kind: 'MONTHLY_RECAP', ref: '2026-10', sentAt: ago(HOUR) }],
  });

  it('is told once to a subscriber who paid under an older one', () => {
    expect(nextLifecycleEmail(subscriber)).toEqual({
      kind: 'TERMS_UPDATED',
      ref: '2026-11-27',
    });
    expect(
      nextLifecycleEmail({
        ...subscriber,
        sent: [
          ...subscriber.sent,
          { kind: 'TERMS_UPDATED', ref: '2026-11-27', sentAt: ago(HOUR) },
        ],
      }),
    ).toBeNull();
  });

  it('is told again for the version after', () => {
    expect(
      nextLifecycleEmail({
        ...subscriber,
        termsUpdate: '2026-12-12',
        sent: [{ kind: 'TERMS_UPDATED', ref: '2026-11-27', sentAt: ago(DAY) }],
      }),
    ).toEqual({ kind: 'TERMS_UPDATED', ref: '2026-12-12' });
  });

  it('is not for free accounts, those who accepted it, or the night', () => {
    expect(
      nextLifecycleEmail({ ...subscriber, isSupporter: false }),
    ).toBeNull();
    expect(nextLifecycleEmail({ ...subscriber, termsUpdate: null })).toBeNull();
    expect(
      nextLifecycleEmail({ ...subscriber, billingEnabled: false }),
    ).toBeNull();
    expect(nextLifecycleEmail({ ...subscriber, localHour: 3 })).toBeNull();
  });
});

describe('a one-time Supporter payment', () => {
  const inDays = (days: number) => new Date(NOW.getTime() + days * DAY);
  // An old account that no onboarding email is for any more
  const old = { createdAt: ago(400 * DAY), emailTips: false };
  const running = (days: number) =>
    state({
      ...old,
      isSupporter: true,
      oncePayment: { endsAt: inDays(days), ranItsCourse: true },
    });
  const ref = (days: number) => inDays(days).toISOString().slice(0, 10);

  it('is announced as ending two weeks before, once', () => {
    expect(nextLifecycleEmail(running(30))).toBeNull();
    expect(nextLifecycleEmail(running(14))).toEqual({
      kind: 'SUPPORTER_ONCE_ENDING',
      ref: ref(14),
    });
    expect(
      nextLifecycleEmail({
        ...running(10),
        sent: [
          { kind: 'SUPPORTER_ONCE_ENDING', ref: ref(10), sentAt: ago(4 * DAY) },
        ],
      }),
    ).toBeNull();
  });

  it('is announced again when extended, for its new end', () => {
    expect(
      nextLifecycleEmail({
        ...running(12),
        sent: [
          {
            kind: 'SUPPORTER_ONCE_ENDING',
            ref: '2025-11-20',
            sentAt: ago(350 * DAY),
          },
        ],
      }),
    ).toEqual({ kind: 'SUPPORTER_ONCE_ENDING', ref: ref(12) });
  });

  it('does not wait for the spacing between emails', () => {
    expect(
      nextLifecycleEmail({
        ...running(3),
        sent: [{ kind: 'MONTHLY_RECAP', ref: '2026-10', sentAt: ago(HOUR) }],
      }),
    ).toEqual({ kind: 'SUPPORTER_ONCE_ENDING', ref: ref(3) });
  });

  it('is said to have ended, once, to whoever is not a Supporter again', () => {
    const ended = state({
      ...old,
      oncePayment: { endsAt: ago(DAY), ranItsCourse: true },
    });
    expect(nextLifecycleEmail(ended)).toEqual({
      kind: 'SUPPORTER_ONCE_ENDED',
      ref: ago(DAY).toISOString().slice(0, 10),
    });
    expect(
      nextLifecycleEmail({
        ...ended,
        sent: [
          {
            kind: 'SUPPORTER_ONCE_ENDED',
            ref: ago(DAY).toISOString().slice(0, 10),
            sentAt: ago(HOUR),
          },
        ],
      }),
    ).toBeNull();
    expect(nextLifecycleEmail({ ...ended, isSupporter: true })).toBeNull();
  });

  it('gets no thanks for a year when a refund cut it short', () => {
    expect(
      nextLifecycleEmail(
        state({
          ...old,
          oncePayment: { endsAt: ago(DAY), ranItsCourse: false },
        }),
      ),
    ).toBeNull();
  });

  it('is old news after two weeks, and silent without billing or at night', () => {
    expect(
      nextLifecycleEmail(
        state({
          ...old,
          oncePayment: { endsAt: ago(20 * DAY), ranItsCourse: true },
        }),
      ),
    ).toBeNull();
    expect(
      nextLifecycleEmail({ ...running(5), billingEnabled: false }),
    ).toBeNull();
    expect(nextLifecycleEmail({ ...running(5), localHour: 3 })).toBeNull();
  });
});

describe('the letter of the support campaign', () => {
  // An old account that no onboarding email is for any more
  const due = (overrides: Partial<LifecycleState> = {}) =>
    state({
      createdAt: ago(400 * DAY),
      emailTips: false,
      supportLetter: { year: '2026', list: 'news' },
      ...overrides,
    });

  it('goes once a campaign, from the list of its reader', () => {
    expect(nextLifecycleEmail(due())).toEqual({
      kind: 'SUPPORT_LETTER',
      ref: '2026',
      list: 'news',
    });
    expect(
      nextLifecycleEmail(
        due({ supportLetter: { year: '2026', list: 'recap' } }),
      ),
    ).toEqual({ kind: 'SUPPORT_LETTER', ref: '2026', list: 'recap' });
    expect(
      nextLifecycleEmail(
        due({
          sent: [{ kind: 'SUPPORT_LETTER', ref: '2026', sentAt: ago(3 * DAY) }],
        }),
      ),
    ).toBeNull();
  });

  it('goes again the year after', () => {
    expect(
      nextLifecycleEmail(
        due({
          supportLetter: { year: '2027', list: 'news' },
          sent: [
            { kind: 'SUPPORT_LETTER', ref: '2026', sentAt: ago(365 * DAY) },
          ],
        }),
      ),
    ).toMatchObject({ kind: 'SUPPORT_LETTER', ref: '2027' });
  });

  it('comes before the monthly recap, and keeps the spacing between emails', () => {
    const recapDue = {
      localDay: 3,
      previousMonthActivityCount: 9,
    };
    expect(nextLifecycleEmail(due(recapDue))).toMatchObject({
      kind: 'SUPPORT_LETTER',
    });
    expect(
      nextLifecycleEmail(
        due({
          sent: [{ kind: 'MONTHLY_RECAP', ref: '2026-10', sentAt: ago(DAY) }],
        }),
      ),
    ).toBeNull();
  });

  it('waits for the day after the Monday email, and for the morning', () => {
    expect(nextLifecycleEmail(due({ localWeekday: 1 }))).toBeNull();
    expect(
      nextLifecycleEmail(due({ localWeekday: 1, emailWeekly: false })),
    ).toMatchObject({ kind: 'SUPPORT_LETTER' });
    expect(nextLifecycleEmail(due({ localHour: 6 }))).toBeNull();
  });

  it('is not for a Supporter, nor without billing', () => {
    expect(nextLifecycleEmail(due({ isSupporter: true }))).toBeNull();
    expect(nextLifecycleEmail(due({ billingEnabled: false }))).toBeNull();
  });

  it('keeps the one-time ask away for two months', () => {
    const asked = (sentAt: Date) =>
      state({
        createdAt: ago(400 * DAY),
        emailTips: false,
        newsConsent: true,
        providers: [garmin({ createdAt: ago(300 * DAY) })],
        activityCount: 80,
        sent: [{ kind: 'SUPPORT_LETTER', ref: '2026', sentAt }],
      });

    expect(nextLifecycleEmail(asked(ago(30 * DAY)))).toBeNull();
    expect(nextLifecycleEmail(asked(ago(61 * DAY)))).toEqual({
      kind: 'SUPPORTER_ASK',
      ref: '',
    });
  });
});
