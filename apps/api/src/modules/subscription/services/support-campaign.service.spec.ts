import { SupportCampaignService } from './support-campaign.service';

interface Options {
  env?: Record<string, string | undefined>;
  billingEnabled?: boolean;
  timeZone?: string | null;
  dismissedAt?: Date | null;
  supporterPerks?: boolean;
  tiers?: number[] | null;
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
        supportCampaignDismissedAt: dismissedAt,
      }),
    },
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
    ).resolves.toEqual({ phase: 'running', coveragePercent: 34, banner: true });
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
    ).resolves.toEqual({
      phase: 'running',
      coveragePercent: 34,
      banner: false,
    });
    await expect(
      setup({ dismissedAt }).service.stateFor(1, at('2026-12-28T12:00:00Z')),
    ).resolves.toEqual({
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
    });
  });
});
