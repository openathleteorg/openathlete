import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ClubRole } from '@openathlete/database';
import {
  CLUB_MEMBER_LIMIT_ERROR,
  FEATURE_LOCKED_ERROR,
  Feature,
  OFFERS,
  Offer,
  OfferEntitlements,
} from '@openathlete/shared';

import { PrismaService } from '../../prisma/services/prisma.service';
import { FeatureAccessService, clubPlanRuns } from './feature-access.service';
import { StripeService } from './stripe.service';
import { SubscriptionService } from './subscription.service';

const FREE_COACH = 1;
const SUPPORTER = 2;
const OWNER_FREE = 3;
const OWNER_COACH = 4;
const COACH = 5;
const OWNER_SUPPORTER = 6;
const CLUB_OF_FREE_OWNER = 10;
const CLUB_OF_COACH = 20;
const CLUB_OF_SUPPORTER = 30;

function build({
  billing = true,
  clock,
  members = { athletes: 0, staff: 1 },
  clubPlans = [],
}: {
  billing?: boolean;
  clock?: string;
  /** Members of every club of the fixture */
  members?: { athletes: number; staff: number };
  /** Clubs on the Club plan */
  clubPlans?: number[];
} = {}) {
  const offers: Record<number, Offer> = {
    [FREE_COACH]: Offer.FREE,
    [SUPPORTER]: Offer.SUPPORTER,
    [OWNER_FREE]: Offer.FREE,
    [OWNER_COACH]: Offer.COACH,
    [COACH]: Offer.COACH,
    [OWNER_SUPPORTER]: Offer.SUPPORTER,
  };
  const getOrCreateSubscription = jest.fn(async (userId: number) => ({
    userId,
  }));
  const subscriptionService = {
    getOrCreateSubscription,
    entitlements: (subscription: { userId: number }): OfferEntitlements =>
      OFFERS[offers[subscription.userId]],
  } as unknown as SubscriptionService;
  // FREE_COACH coaches athlete 100 in the club of a Coach, athlete 200 in
  // a free owner's club, and is staff of the first club only. Athlete 400
  // is their demo athlete, 500 one they invited
  const links: {
    userId: number;
    athleteId: number;
    clubId: number | null;
    origin: 'DEMO' | null;
    athlete: { userId: number };
  }[] = [
    {
      userId: FREE_COACH,
      athleteId: 100,
      clubId: CLUB_OF_COACH,
      origin: null,
      athlete: { userId: 1100 },
    },
    {
      userId: FREE_COACH,
      athleteId: 200,
      clubId: CLUB_OF_FREE_OWNER,
      origin: null,
      athlete: { userId: 1200 },
    },
    {
      userId: FREE_COACH,
      athleteId: 400,
      clubId: null,
      origin: 'DEMO',
      athlete: { userId: 1400 },
    },
    {
      userId: FREE_COACH,
      athleteId: 500,
      clubId: null,
      origin: null,
      athlete: { userId: 1500 },
    },
  ];
  const prisma = {
    coachAthlete: {
      findMany: jest.fn(
        async ({
          where,
        }: {
          where: {
            userId: number;
            AND: [
              unknown,
              {
                OR: {
                  athleteId?: { in: number[] };
                  athlete?: { userId: { in: number[] } };
                }[];
              },
            ];
          };
        }) =>
          links.filter(
            (link) =>
              link.userId === where.userId &&
              // Through a club, or the demo athlete
              (link.clubId !== null || link.origin === 'DEMO') &&
              where.AND[1].OR.some(
                (clause) =>
                  clause.athleteId?.in.includes(link.athleteId) ||
                  clause.athlete?.userId.in.includes(link.athlete.userId),
              ),
          ),
      ),
    },
    clubSubscription: {
      findUnique: jest.fn(async ({ where }: { where: { clubId: number } }) =>
        clubPlans.includes(where.clubId)
          ? {
              status: 'active',
              currentPeriodEnd: null,
              stripeSubscriptionId: 'sub_club',
            }
          : null,
      ),
    },
    clubMember: {
      count: jest.fn(
        async ({ where }: { where: { role: ClubRole | { not: ClubRole } } }) =>
          where.role === ClubRole.ATHLETE ? members.athletes : members.staff,
      ),
      findMany: jest.fn(async ({ where }: { where: { userId: number } }) =>
        where.userId === FREE_COACH ? [{ clubId: CLUB_OF_COACH }] : [],
      ),
      findFirst: jest.fn(
        async ({ where }: { where: { clubId: number; role: ClubRole } }) =>
          ({
            [CLUB_OF_FREE_OWNER]: { userId: OWNER_FREE },
            [CLUB_OF_COACH]: { userId: OWNER_COACH },
            [CLUB_OF_SUPPORTER]: { userId: OWNER_SUPPORTER },
          })[where.clubId] ?? null,
      ),
    },
  } as unknown as PrismaService;
  const config = {
    get: () => clock,
  } as unknown as ConfigService;
  const service = new FeatureAccessService(
    subscriptionService,
    { billingEnabled: billing } as StripeService,
    prisma,
    config as never,
  );
  return { service, getOrCreateSubscription };
}

describe('FeatureAccessService', () => {
  it('opens every feature without billing, without reading the subscription', async () => {
    const { service, getOrCreateSubscription } = build({ billing: false });
    const map = await service.accessMap(FREE_COACH);
    expect(Object.values(map).every((access) => access.available)).toBe(true);
    expect(await service.can(FREE_COACH, Feature.LAB)).toBe(true);
    expect(getOrCreateSubscription).not.toHaveBeenCalled();
  });

  it('follows the subscription with billing', async () => {
    const { service } = build();
    expect(await service.can(FREE_COACH, Feature.LAB)).toBe(false);
    expect(await service.can(FREE_COACH, Feature.COACH_COLUMNS)).toBe(false);
    expect(await service.can(SUPPORTER, Feature.LAB)).toBe(true);
    // The coach tools are what Coach sells, not Supporter
    expect(await service.can(SUPPORTER, Feature.COACH_COLUMNS)).toBe(false);
    expect(await service.can(COACH, Feature.LAB)).toBe(true);
    expect(await service.can(COACH, Feature.COACH_COLUMNS)).toBe(true);
  });

  it('does not give a club the coach tools for the price of Supporter', async () => {
    const { service } = build();
    expect(
      await service.can(FREE_COACH, Feature.COACH_BROADCAST, {
        clubId: CLUB_OF_SUPPORTER,
      }),
    ).toBe(false);
    expect((await service.clubPerks(CLUB_OF_SUPPORTER)).coachTools).toBe(false);
    expect((await service.clubPerks(CLUB_OF_COACH)).coachTools).toBe(true);
  });

  it('gives club staff the coach tools of an owner who has them, in the club only', async () => {
    const { service } = build();
    const inClub = { clubId: CLUB_OF_COACH };
    expect(await service.can(FREE_COACH, Feature.COACH_BROADCAST, inClub)).toBe(
      true,
    );
    // Not the owner's own Supporter perks
    expect(await service.can(FREE_COACH, Feature.LAB, inClub)).toBe(false);
    expect(await service.can(FREE_COACH, Feature.COACH_BROADCAST)).toBe(false);
    expect(
      await service.can(FREE_COACH, Feature.COACH_BROADCAST, {
        clubId: CLUB_OF_FREE_OWNER,
      }),
    ).toBe(false);
  });

  it('never gives less than the user’s own rights in a club', async () => {
    const { service } = build();
    expect(
      await service.can(COACH, Feature.COACH_COLUMNS, {
        clubId: CLUB_OF_FREE_OWNER,
      }),
    ).toBe(true);
  });

  it('throws FEATURE_LOCKED with the feature key', async () => {
    const { service } = build();
    await expect(service.assert(FREE_COACH, Feature.IMAGES)).rejects.toThrow(
      ForbiddenException,
    );
    try {
      await service.assert(FREE_COACH, Feature.IMAGES);
    } catch (error) {
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: FEATURE_LOCKED_ERROR,
        feature: Feature.IMAGES,
      });
    }
  });

  it('opens the coach tools on the demo athlete, where a coach tries them, and on no one else', async () => {
    const { service } = build();
    const can = (athleteIds: number[]) =>
      service.canAsCoach(FREE_COACH, Feature.COACH_MONITORING_VIEW, {
        athleteIds,
      });
    expect(await can([400])).toBe(true);
    expect(await can([500])).toBe(false);
    expect(await can([400, 500])).toBe(false);
    expect(
      await service.canAsCoach(FREE_COACH, Feature.COACH_READINESS, {
        athleteUserIds: [1400],
      }),
    ).toBe(true);
  });

  it('takes FEATURES_CLOCK as today', () => {
    expect(build({ clock: '2027-01-15' }).service.now().toISOString()).toBe(
      '2027-01-15T12:00:00.000Z',
    );
    expect(Math.abs(build().service.now().getTime() - Date.now())).toBeLessThan(
      1000,
    );
  });

  it('gives coach tools for athletes reached through the club of an owner who has them', async () => {
    const { service } = build();
    const can = (athletes: {
      athleteIds?: number[];
      athleteUserIds?: number[];
    }) => service.canAsCoach(FREE_COACH, Feature.COACH_THRESHOLDS, athletes);
    expect(await can({ athleteIds: [100] })).toBe(true);
    expect(await can({ athleteUserIds: [1100] })).toBe(true);
    // Every athlete must be covered
    expect(await can({ athleteIds: [100, 200] })).toBe(false);
    expect(await can({ athleteIds: [300] })).toBe(false);
    // The whole dashboard: staff of such a club
    expect(await can({})).toBe(true);
    expect(await service.canAsCoach(OWNER_FREE, Feature.COACH_COLUMNS)).toBe(
      false,
    );
    // The app shows the tools unlocked to such staff
    const map = await service.accessMap(FREE_COACH);
    expect(map[Feature.COACH_COLUMNS].available).toBe(true);
    expect(map[Feature.LAB].available).toBe(false);
  });

  it('limits a free club by its members, never by its owner', async () => {
    const full = build({ members: { athletes: 30, staff: 3 } }).service;
    expect(await full.clubHasRoom(CLUB_OF_FREE_OWNER, 'athlete')).toBe(false);
    expect(await full.clubHasRoom(CLUB_OF_FREE_OWNER, 'staff')).toBe(false);
    // Not even a paying owner lifts the limit: that is the Club plan
    expect(await full.clubHasRoom(CLUB_OF_COACH, 'athlete')).toBe(false);
    await expect(
      full.assertClubHasRoom(CLUB_OF_FREE_OWNER, 'athlete'),
    ).rejects.toMatchObject({
      response: { code: CLUB_MEMBER_LIMIT_ERROR, kind: 'athlete', limit: 30 },
    });

    const room = build({ members: { athletes: 29, staff: 2 } }).service;
    expect(await room.clubHasRoom(CLUB_OF_FREE_OWNER, 'athlete')).toBe(true);
    expect(await room.clubHasRoom(CLUB_OF_FREE_OWNER, 'staff')).toBe(true);
    expect(await room.clubCapacity(CLUB_OF_FREE_OWNER)).toEqual({
      plan: 'free',
      athletes: 29,
      maxAthletes: 30,
      staff: 2,
      maxStaff: 3,
    });
  });

  it('gives a club on the Club plan more room, and its staff the coach tools', async () => {
    const { service } = build({
      members: { athletes: 80, staff: 9 },
      clubPlans: [CLUB_OF_FREE_OWNER],
    });
    expect(await service.clubHasRoom(CLUB_OF_FREE_OWNER, 'athlete')).toBe(true);
    expect(await service.clubHasRoom(CLUB_OF_FREE_OWNER, 'staff')).toBe(true);
    expect((await service.clubCapacity(CLUB_OF_FREE_OWNER))?.maxAthletes).toBe(
      150,
    );
    // The owner is on the free plan: the club's own plan gives the tools
    expect((await service.clubPerks(CLUB_OF_FREE_OWNER)).coachTools).toBe(true);
    expect((await service.clubPerks(CLUB_OF_SUPPORTER)).coachTools).toBe(false);
  });

  it('counts nothing without billing', async () => {
    const { service } = build({
      billing: false,
      members: { athletes: 500, staff: 50 },
    });
    expect(await service.clubCapacity(CLUB_OF_FREE_OWNER)).toBeNull();
    expect(await service.clubHasRoom(CLUB_OF_FREE_OWNER, 'athlete')).toBe(true);
    await expect(
      service.assertClubHasRoom(CLUB_OF_FREE_OWNER, 'staff'),
    ).resolves.toBeUndefined();
  });

  it('tells a Club plan that runs from one that ended', () => {
    const now = new Date('2027-03-01T00:00:00Z');
    const plan = (over: object) => ({
      status: 'active' as const,
      currentPeriodEnd: null,
      stripeSubscriptionId: null,
      ...over,
    });
    // Granted by hand, until a date
    expect(
      clubPlanRuns(plan({ currentPeriodEnd: new Date('2027-06-30') }), now),
    ).toBe(true);
    expect(
      clubPlanRuns(plan({ currentPeriodEnd: new Date('2027-02-01') }), now),
    ).toBe(false);
    // Billed by Stripe: its status decides, renewals move the date later
    expect(
      clubPlanRuns(
        plan({
          stripeSubscriptionId: 'sub_1',
          currentPeriodEnd: new Date('2027-02-28'),
        }),
        now,
      ),
    ).toBe(true);
    expect(
      clubPlanRuns(
        plan({ status: 'canceled', stripeSubscriptionId: 'sub_1' }),
        now,
      ),
    ).toBe(false);
  });
});
