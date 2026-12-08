import { SupportCampaignService } from './support-campaign.service';

interface Options {
  env?: Record<string, string | undefined>;
  billingEnabled?: boolean;
  timeZone?: string | null;
  dismissedAt?: Date | null;
  supporterPerks?: boolean;
  tiers?: number[] | null;
  createdAt?: Date;
  letterSeenAt?: Date | null;
  news?: boolean;
  emailRecap?: boolean;
  letterSent?: { ref: string; sentAt: Date } | null;
}

function setup({
  env = {
    SUPPORT_CAMPAIGN_START: '2026-12-01',
    SUPPORT_CAMPAIGN_END: '2026-12-31',
  },
  billingEnabled = true,
  timeZone = 'Europe/Paris',
  dismissedAt = null,
  supporterPerks = false,
  tiers = [34, 0, 0, 0],
  createdAt = new Date('2026-03-01T08:00:00Z'),
  letterSeenAt = null,
  news = true,
  emailRecap = true,
  letterSent = null,
}: Options = {}) {
  const transparency = {
    get: jest
      .fn()
      .mockResolvedValue({ supporters: { count: 9, goal: 100 }, tiers }),
  };
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue({
        timeZone,
        createdAt,
        supportCampaignDismissedAt: dismissedAt,
        supportLetterSeenAt: letterSeenAt,
        emailNewsConsentAt: news ? new Date('2026-04-01T08:00:00Z') : null,
        emailRecap,
        lifecycleEmails: letterSent ? [letterSent] : [],
      }),
    },
    event: { count: jest.fn().mockResolvedValue(142) },
  };
  const service = new SupportCampaignService(
    { get: (key: string) => env[key] } as never,
    prisma as never,
    { billingEnabled } as never,
    {
      getOrCreateSubscription: jest.fn().mockResolvedValue({}),
      entitlements: () => ({ supporterPerks }),
    } as never,
    transparency as never,
  );
  return { service, prisma, transparency };
}

const at = (iso: string) => new Date(iso);

describe('SupportCampaignService', () => {
  it('shows the banner during the campaign, with the share of the costs covered', async () => {
    const { service } = setup();
    await expect(
      service.stateFor(1, at('2026-12-10T12:00:00Z')),
    ).resolves.toEqual({
      phase: 'running',
      coveragePercent: 34,
      banner: true,
      letter: null,
    });
  });

  it('is off without billing, without both days, and outside the campaign', async () => {
    const day = at('2026-12-10T12:00:00Z');
    await expect(
      setup({ billingEnabled: false }).service.stateFor(1, day),
    ).resolves.toBeNull();
    await expect(
      setup({ env: { SUPPORT_CAMPAIGN_START: '2026-12-01' } }).service.stateFor(
        1,
        day,
      ),
    ).resolves.toBeNull();
    await expect(
      setup({
        env: { SUPPORT_CAMPAIGN_START: '', SUPPORT_CAMPAIGN_END: '' },
      }).service.stateFor(1, day),
    ).resolves.toBeNull();
    await expect(
      setup().service.stateFor(1, at('2026-11-30T12:00:00Z')),
    ).resolves.toBeNull();
    await expect(
      setup().service.stateFor(1, at('2027-01-01T12:00:00Z')),
    ).resolves.toBeNull();
  });

  it('never asks someone who already has Supporter rights', async () => {
    const { service, transparency } = setup({ supporterPerks: true });
    await expect(
      service.stateFor(1, at('2026-12-10T12:00:00Z')),
    ).resolves.toBeNull();
    expect(transparency.get).not.toHaveBeenCalled();
  });

  it("starts and ends on the user's own days", async () => {
    // 1 December has begun in Auckland, not yet in Los Angeles
    const instant = at('2026-11-30T12:00:00Z');
    await expect(
      setup({ timeZone: 'Pacific/Auckland' }).service.stateFor(1, instant),
    ).resolves.toMatchObject({ phase: 'running' });
    await expect(
      setup({ timeZone: 'America/Los_Angeles' }).service.stateFor(1, instant),
    ).resolves.toBeNull();
    // An unknown time zone falls back instead of failing
    await expect(
      setup({ timeZone: null }).service.stateFor(1, at('2026-12-10T12:00:00Z')),
    ).resolves.toMatchObject({ phase: 'running' });
  });

  it('keeps a closed banner closed, until the last days', async () => {
    const dismissedAt = at('2026-12-03T09:00:00Z');
    await expect(
      setup({ dismissedAt }).service.stateFor(1, at('2026-12-20T12:00:00Z')),
    ).resolves.toMatchObject({
      phase: 'running',
      coveragePercent: 34,
      banner: false,
    });
    await expect(
      setup({ dismissedAt }).service.stateFor(1, at('2026-12-28T12:00:00Z')),
    ).resolves.toMatchObject({
      phase: 'last-days',
      coveragePercent: 34,
      banner: true,
    });
    await expect(
      setup({ dismissedAt: at('2026-12-28T13:00:00Z') }).service.stateFor(
        1,
        at('2026-12-30T12:00:00Z'),
      ),
    ).resolves.toMatchObject({ phase: 'last-days', banner: false });
  });

  it('shows no figure when the funding tiers are not configured', async () => {
    await expect(
      setup({ tiers: null }).service.stateFor(1, at('2026-12-10T12:00:00Z')),
    ).resolves.toEqual({
      phase: 'running',
      coveragePercent: null,
      banner: true,
      letter: null,
    });
  });

  describe('the letter', () => {
    const letterDay = at('2026-12-15T12:00:00Z');

    it('comes two weeks in, with the activities of the year and the year it asks for', async () => {
      const { service, prisma } = setup();

      await expect(
        service.stateFor(1, at('2026-12-14T12:00:00Z')),
      ).resolves.toMatchObject({ letter: null });
      expect(prisma.event.count).not.toHaveBeenCalled();

      await expect(service.stateFor(1, letterDay)).resolves.toMatchObject({
        letter: { activities: 142, nextYear: 2027 },
      });
      expect(prisma.event.count).toHaveBeenCalledWith({
        where: {
          athlete: { userId: 1 },
          type: 'ACTIVITY',
          startDate: { gte: at('2026-01-01T00:00:00Z') },
        },
      });
    });

    it('is shown once: not again once seen during this campaign', async () => {
      await expect(
        setup({ letterSeenAt: at('2026-12-15T18:00:00Z') }).service.stateFor(
          1,
          at('2026-12-16T12:00:00Z'),
        ),
      ).resolves.toMatchObject({ letter: null });
      // Last year's does not count
      await expect(
        setup({ letterSeenAt: at('2025-12-16T18:00:00Z') }).service.stateFor(
          1,
          letterDay,
        ),
      ).resolves.toMatchObject({ letter: { nextYear: 2027 } });
    });

    it('is not for an account of less than thirty days', async () => {
      await expect(
        setup({ createdAt: at('2026-11-20T08:00:00Z') }).service.stateFor(
          1,
          letterDay,
        ),
      ).resolves.toMatchObject({ banner: true, letter: null });
    });

    it('is never for someone with Supporter rights', async () => {
      await expect(
        setup({ supporterPerks: true }).service.stateFor(1, letterDay),
      ).resolves.toBeNull();
    });
  });

  describe('previewed for an account', () => {
    const letterDay = at('2026-12-15T12:00:00Z');
    const preview = (options: Options = {}, now = letterDay) =>
      setup(options).service.preview(1, now);

    it('says everything a free account sees on the day of the letter', async () => {
      await expect(preview()).resolves.toEqual([
        'Campaign: 2026-12-01 to 2026-12-31, letter from 2026-12-15',
        'Today for this account: 2026-12-15 (Europe/Paris)',
        'Costs covered: 34%',
        'Supporter rights: no',
        'Banner: shown (running)',
        'Letter in the app: shown at the next visit on the web or in the iOS app, with 142 activities this year',
        'Letter by email: to be sent, from the "news" list, between 8:00 and 21:00 their time',
      ]);
    });

    it('says why not, before the letter is out', async () => {
      const lines = await preview({}, at('2026-12-10T12:00:00Z'));
      expect(lines).toContain(
        'Letter in the app: not shown (the letter is out from 2026-12-15)',
      );
      expect(lines).toContain(
        'Letter by email: not sent (the letter is out from 2026-12-15)',
      );
    });

    it('says why not, for a recent account, a Supporter, and someone on no list', async () => {
      const recent = await preview({ createdAt: at('2026-12-01T08:00:00Z') });
      expect(recent.join('\n')).toMatch(
        /Letter in the app: not shown \(account created on 2026-12-01, less than 30 days ago\)/,
      );
      expect(recent.join('\n')).toMatch(/Letter by email: not sent \(account/);

      const supporter = await preview({ supporterPerks: true });
      expect(supporter).toEqual(
        expect.arrayContaining([
          'Supporter rights: yes',
          'Banner: not shown (has Supporter rights)',
          'Letter in the app: not shown (has Supporter rights)',
          'Letter by email: not sent (has Supporter rights)',
        ]),
      );

      const quiet = await preview({ news: false });
      expect(quiet.at(-1)).toMatch(/not sent \(on neither list/);
    });

    it('sends the recap subscribers theirs when the instance says so', async () => {
      const lines = await preview({
        news: false,
        env: {
          SUPPORT_CAMPAIGN_START: '2026-12-01',
          SUPPORT_CAMPAIGN_END: '2026-12-31',
          SUPPORT_LETTER_INCLUDE_RECAP: 'true',
        },
      });
      expect(lines.at(-1)).toContain('from the "recap" list');
    });

    it('says what was seen, closed and sent already', async () => {
      const lines = await preview(
        {
          dismissedAt: at('2026-12-03T09:00:00Z'),
          letterSeenAt: at('2026-12-15T18:00:00Z'),
          letterSent: { ref: '2026', sentAt: at('2026-12-15T09:00:00Z') },
        },
        at('2026-12-20T12:00:00Z'),
      );
      expect(lines).toEqual(
        expect.arrayContaining([
          'Banner: not shown (closed on 2026-12-03)',
          'Letter in the app: not shown (already seen on 2026-12-15)',
          'Letter by email: not sent (already sent on 2026-12-15)',
        ]),
      );
    });

    it('says so when there is no campaign or no billing', async () => {
      await expect(preview({ billingEnabled: false })).resolves.toEqual([
        'No campaign: this instance does not sell subscriptions.',
      ]);
      await expect(preview({ env: {} })).resolves.toEqual([
        'No campaign: set SUPPORT_CAMPAIGN_START and SUPPORT_CAMPAIGN_END (YYYY-MM-DD).',
      ]);
    });
  });
});
