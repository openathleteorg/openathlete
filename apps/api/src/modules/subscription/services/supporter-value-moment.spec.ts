import { SupportCampaignService } from './support-campaign.service';
import {
  ValueMomentsReachedAt,
  activeDays,
  pendingValueMoment,
} from './supporter-value-moment';

const at = (iso: string) => new Date(iso);
const none: ValueMomentsReachedAt = {
  import_done: null,
  watch_sessions_10: null,
  active_30d: null,
};

describe('pendingValueMoment', () => {
  const now = at('2027-02-10T12:00:00Z');

  it('shows nothing before any moment', () => {
    expect(pendingValueMoment({ now, lastCardAt: null, reachedAt: none })).toBe(
      null,
    );
  });

  it('picks the first moment reached', () => {
    expect(
      pendingValueMoment({
        now,
        lastCardAt: null,
        reachedAt: {
          import_done: at('2027-02-05T08:00:00Z'),
          watch_sessions_10: at('2027-02-01T08:00:00Z'),
          active_30d: at('2027-02-09T08:00:00Z'),
        },
      }),
    ).toBe('watch_sessions_10');
  });

  it('ignores a moment older than 30 days', () => {
    expect(
      pendingValueMoment({
        now,
        lastCardAt: null,
        reachedAt: { ...none, import_done: at('2027-01-10T11:59:00Z') },
      }),
    ).toBe(null);
    expect(
      pendingValueMoment({
        now,
        lastCardAt: null,
        reachedAt: { ...none, import_done: at('2027-01-11T12:00:00Z') },
      }),
    ).toBe('import_done');
  });

  it('waits 30 days after a card, and spends the moments before it', () => {
    const reachedAt = {
      ...none,
      import_done: at('2027-01-01T08:00:00Z'),
      watch_sessions_10: at('2027-01-20T08:00:00Z'),
    };
    // Closed 29 days ago: too soon for the watch moment
    expect(
      pendingValueMoment({
        now,
        lastCardAt: at('2027-01-12T13:00:00Z'),
        reachedAt,
      }),
    ).toBe(null);
    // Closed 30 days ago: the watch moment came after it
    expect(
      pendingValueMoment({
        now,
        lastCardAt: at('2027-01-11T12:00:00Z'),
        reachedAt,
      }),
    ).toBe('watch_sessions_10');
    // Closed after both: nothing left
    expect(
      pendingValueMoment({
        now: at('2027-02-25T12:00:00Z'),
        lastCardAt: at('2027-01-21T12:00:00Z'),
        reachedAt,
      }),
    ).toBe(null);
  });
});

describe('activeDays', () => {
  it('counts UTC days with an activity, whatever the server time zone', () => {
    expect(
      activeDays([
        at('2027-01-01T00:30:00Z'),
        at('2027-01-01T23:30:00Z'),
        at('2027-01-02T00:00:00Z'),
        // 23:30 in New York on the 2nd, the 3rd in UTC
        at('2027-01-02T23:30:00-05:00'),
      ]),
    ).toBe(3);
  });
});

interface Options {
  billingEnabled?: boolean;
  campaign?: boolean;
  timeZone?: string | null;
  supporterPerks?: boolean;
  lastCardAt?: Date | null;
  tiers?: number[] | null;
}

function setup({
  billingEnabled = true,
  campaign = true,
  timeZone = 'Europe/Paris',
  supporterPerks = false,
  lastCardAt = null,
  tiers = [34, 0, 0, 0],
}: Options = {}) {
  const env: Record<string, string | undefined> = campaign
    ? {
        SUPPORT_CAMPAIGN_START: '2026-12-01',
        SUPPORT_CAMPAIGN_END: '2026-12-31',
      }
    : {};
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue({
        timeZone,
        createdAt: at('2026-11-01T08:00:00Z'),
        supporterValueCardAt: lastCardAt,
      }),
    },
    athlete: {
      findUnique: jest.fn().mockResolvedValue({
        athleteId: 7,
        providerAccounts: [
          {
            createdAt: at('2026-11-20T08:00:00Z'),
            fullImportCompletedAt: at('2026-11-20T09:00:00Z'),
          },
        ],
      }),
    },
    event: {
      count: jest.fn().mockResolvedValue(1),
      findMany: jest.fn().mockResolvedValue([]),
    },
    providerWorkoutExport: { groupBy: jest.fn().mockResolvedValue([]) },
  };
  const service = new SupportCampaignService(
    { get: (key: string) => env[key] } as never,
    prisma as never,
    { billingEnabled } as never,
    {
      getOrCreateSubscription: jest.fn().mockResolvedValue({}),
      entitlements: () => ({ supporterPerks }),
    } as never,
    {
      get: jest
        .fn()
        .mockResolvedValue({ supporters: { count: 9, goal: 100 }, tiers }),
    } as never,
  );
  return { service, prisma };
}

describe('SupportCampaignService.valueCardFor', () => {
  // The history came in on 20 November; the campaign runs through December
  const before = at('2026-11-25T12:00:00Z');

  it('shows the card after the import, with the share of the costs covered', async () => {
    await expect(setup().service.valueCardFor(1, before)).resolves.toEqual({
      moment: 'import_done',
      coveragePercent: 34,
    });
  });

  it('shows nothing during the campaign, in the user’s own time zone', async () => {
    // 30 November, 12:00 UTC: already 1 December in Auckland
    const eve = at('2026-11-30T12:00:00Z');
    await expect(
      setup({ timeZone: 'Pacific/Auckland' }).service.valueCardFor(1, eve),
    ).resolves.toBeNull();
    await expect(
      setup({ timeZone: 'America/Los_Angeles' }).service.valueCardFor(1, eve),
    ).resolves.toMatchObject({ moment: 'import_done' });
    await expect(
      setup({ campaign: false }).service.valueCardFor(
        1,
        at('2026-12-10T12:00:00Z'),
      ),
    ).resolves.toMatchObject({ moment: 'import_done' });
  });

  it('shows nothing to a Supporter, without billing, or within 30 days of a card', async () => {
    const off = [
      setup({ supporterPerks: true }),
      setup({ billingEnabled: false }),
      setup({ lastCardAt: at('2026-11-21T08:00:00Z') }),
    ];
    for (const { service } of off) {
      await expect(service.valueCardFor(1, before)).resolves.toBeNull();
    }
    // Without billing, nothing is read at all
    const { service, prisma } = setup({ billingEnabled: false });
    await service.valueCardFor(1, before);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });
});
