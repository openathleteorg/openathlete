import { ForbiddenException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ClubPlanOffer,
  ClubRole,
  ClubSubscription,
} from '@openathlete/database';
import {
  ApiEnvSchemaType,
  CLUB_MEMBER_LIMIT_ERROR,
  ClubDetailDto,
  ClubMemberKind,
  ClubPlan,
  FEATURE_LOCKED_ERROR,
  Feature,
  FeatureAccessDto,
  FeatureAccessMap,
  FeatureName,
  FeaturePerks,
  clubHasRoom,
  clubLimits,
  featureAccess,
  featureAccessMap,
  nextOrganisationTier,
} from '@openathlete/shared';

import { AnalyticsService } from 'src/modules/analytics/analytics.service';

import { PrismaService } from '../../prisma/services/prisma.service';
import { clubPlanRuns } from './club-plan-runs';
import { StripeService } from './stripe.service';
import { SubscriptionService } from './subscription.service';

/** Where a feature is used: in a club, the owner's rights count too */
export interface FeatureContext {
  clubId?: number | null;
}

const NO_PERKS: FeaturePerks = { supporterPerks: false, coachTools: false };

/** The database, or a transaction of it */
type ClubReader = Pick<PrismaService, 'clubSubscription' | 'clubMember'>;

function planName(plan: ClubSubscription | null): ClubPlan {
  if (!plan) return 'free';
  return plan.offer === ClubPlanOffer.ORGANISATION ? 'organisation' : 'club';
}

@Injectable()
export class FeatureAccessService {
  constructor(
    private readonly subscriptionService: SubscriptionService,
    private readonly stripeService: StripeService,
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<ApiEnvSchemaType, true>,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  /**
   * Today for the feature registry. FEATURES_CLOCK moves it, for the E2E
   * tests and local reviews of early access; billing still decides first.
   */
  now(): Date {
    const clock = this.configService.get('FEATURES_CLOCK', { infer: true });
    return clock ? new Date(`${clock}T12:00:00Z`) : new Date();
  }

  /** The user's own perks, from their subscription */
  async perksOf(userId: number): Promise<FeaturePerks> {
    const subscription =
      await this.subscriptionService.getOrCreateSubscription(userId);
    const { supporterPerks, coachTools } =
      this.subscriptionService.entitlements(subscription);
    return { supporterPerks, coachTools };
  }

  /**
   * A club's staff has the coach tools, in the club, when its owner has
   * them (Coach, Coach Pro, a trial, or a subscription from before they
   * were sold) or when the club has the Club plan or Organisation. A Supporter owner does
   * not give them: for the price of Supporter, a club would otherwise
   * coach without limit.
   */
  async clubPerks(clubId: number): Promise<FeaturePerks> {
    const owner = await this.prisma.clubMember.findFirst({
      where: { clubId, role: ClubRole.OWNER },
      select: { userId: true },
    });
    const perks = owner ? await this.perksOf(owner.userId) : NO_PERKS;
    // The Club plan gives the staff the coach tools, whoever owns the club
    if (!perks.coachTools && (await this.clubPlan(clubId)) !== 'free') {
      return { ...perks, coachTools: true };
    }
    return perks;
  }

  private async perksIn(
    userId: number,
    context: FeatureContext,
  ): Promise<FeaturePerks> {
    const own = await this.perksOf(userId);
    if (!context.clubId) return own;
    const club = await this.clubPerks(context.clubId);
    // Never less than the user's own rights
    return {
      supporterPerks: own.supporterPerks,
      coachTools: own.coachTools || club.coachTools,
    };
  }

  async access(
    userId: number,
    feature: Feature,
    context: FeatureContext = {},
  ): Promise<FeatureAccessDto> {
    const billingEnabled = this.stripeService.billingEnabled;
    // Without billing nothing is locked: no database read needed
    const perks = billingEnabled
      ? await this.perksIn(userId, context)
      : NO_PERKS;
    return featureAccess(feature, { billingEnabled, perks, now: this.now() });
  }

  async can(
    userId: number,
    feature: Feature,
    context: FeatureContext = {},
  ): Promise<boolean> {
    return (await this.access(userId, feature, context)).available;
  }

  /** Throws the 403 the app turns into the feature's paywall */
  async assert(
    userId: number,
    feature: Feature,
    context: FeatureContext = {},
  ): Promise<void> {
    if (!(await this.can(userId, feature, context))) {
      throw featureLockedException(feature);
    }
  }

  /**
   * A coach tool the user may use on these athletes: with their own rights,
   * or for athletes they reach only through clubs whose owner has the coach
   * tools. Without athletes (a whole dashboard): their own rights, or staff
   * of such a club.
   */
  async canAsCoach(
    userId: number,
    feature: Feature,
    athletes: { athleteIds?: number[]; athleteUserIds?: number[] } = {},
  ): Promise<boolean> {
    const own = await this.access(userId, feature);
    if (own.available) return true;
    if (own.reason !== 'locked') return false;

    const ids = athletes.athleteIds ?? [];
    const userIds = athletes.athleteUserIds ?? [];
    if (ids.length === 0 && userIds.length === 0) {
      const staffOf = await this.prisma.clubMember.findMany({
        where: { userId, role: { not: ClubRole.ATHLETE } },
        select: { clubId: true },
      });
      for (const { clubId } of staffOf) {
        if ((await this.clubPerks(clubId)).coachTools) return true;
      }
      return false;
    }

    const links = await this.prisma.coachAthlete.findMany({
      where: {
        userId,
        clubId: { not: null },
        OR: [
          ...(ids.length ? [{ athleteId: { in: ids } }] : []),
          ...(userIds.length ? [{ athlete: { userId: { in: userIds } } }] : []),
        ],
      },
      select: {
        athleteId: true,
        clubId: true,
        athlete: { select: { userId: true } },
      },
    });
    const clubs = new Map<number, boolean>();
    const covered = new Set<string>();
    for (const link of links) {
      const clubId = link.clubId as number;
      if (!clubs.has(clubId)) {
        clubs.set(clubId, (await this.clubPerks(clubId)).coachTools);
      }
      if (clubs.get(clubId)) {
        covered.add(`a${link.athleteId}`);
        covered.add(`u${link.athlete.userId}`);
      }
    }
    return (
      ids.every((id) => covered.has(`a${id}`)) &&
      userIds.every((id) => covered.has(`u${id}`))
    );
  }

  /** canAsCoach, or the 403 the app turns into the paywall */
  async assertAsCoach(
    userId: number,
    feature: Feature,
    athletes: { athleteIds?: number[]; athleteUserIds?: number[] } = {},
  ): Promise<void> {
    if (!(await this.canAsCoach(userId, feature, athletes))) {
      throw featureLockedException(feature);
    }
  }

  /** The club's plan that runs now; null when the club is on the free one */
  private async runningPlan(
    clubId: number,
    client: ClubReader,
  ): Promise<ClubSubscription | null> {
    const plan = await client.clubSubscription.findUnique({
      where: { clubId },
    });
    return plan && clubPlanRuns(plan, new Date()) ? plan : null;
  }

  /** The plan a club runs on: Club, Organisation, or free within its limits */
  async clubPlan(
    clubId: number,
    client: ClubReader = this.prisma,
  ): Promise<ClubPlan> {
    return planName(await this.runningPlan(clubId, client));
  }

  /**
   * Whether following an athlete of the club counts in the coach's own
   * limit: not while the club's Organisation runs, which pays for it.
   */
  async followCountsInLimit(clubId: number): Promise<boolean> {
    return (await this.clubPlan(clubId)) !== 'organisation';
  }

  /**
   * The club's members against the limits of its plan; null without
   * billing, where nothing is limited.
   */
  async clubCapacity(
    clubId: number,
    client: ClubReader = this.prisma,
  ): Promise<ClubDetailDto['capacity']> {
    if (!this.stripeService.billingEnabled) return null;
    const [running, athletes, staff] = await Promise.all([
      this.runningPlan(clubId, client),
      client.clubMember.count({ where: { clubId, role: ClubRole.ATHLETE } }),
      client.clubMember.count({
        where: { clubId, role: { not: ClubRole.ATHLETE } },
      }),
    ]);
    const plan = planName(running);
    const limits = clubLimits(plan, running?.athleteLimit ?? null);
    return {
      plan,
      athletes,
      maxAthletes: limits.athlete,
      staff,
      maxStaff: limits.staff,
    };
  }

  /**
   * Whether the club may take one more member of a kind. A club is never
   * closed: over its limits it keeps everyone and everything it runs, and
   * only a new member is refused.
   */
  async clubHasRoom(
    clubId: number,
    kind: ClubMemberKind,
    client: ClubReader = this.prisma,
  ): Promise<boolean> {
    const capacity = await this.clubCapacity(clubId, client);
    if (!capacity) return true;
    return clubHasRoom(
      capacity.plan,
      kind,
      kind === 'athlete' ? capacity.athletes : capacity.staff,
      capacity.maxAthletes,
    );
  }

  /** clubHasRoom, or the 403 the app turns into "Move to Club" */
  async assertClubHasRoom(
    clubId: number,
    kind: ClubMemberKind,
    client: ClubReader = this.prisma,
  ): Promise<void> {
    const capacity = await this.clubCapacity(clubId, client);
    if (!capacity) return;
    const count = kind === 'athlete' ? capacity.athletes : capacity.staff;
    if (clubHasRoom(capacity.plan, kind, count, capacity.maxAthletes)) return;
    throw new ForbiddenException({
      statusCode: 403,
      code: CLUB_MEMBER_LIMIT_ERROR,
      kind,
      limit: kind === 'athlete' ? capacity.maxAthletes : capacity.maxStaff,
      // An Organisation full of athletes moves to the next tier, or asks
      // for a quote beyond the last one (null)
      ...(capacity.plan === 'organisation' && {
        nextTier:
          nextOrganisationTier(capacity.maxAthletes)?.maxAthletes ?? null,
      }),
      message: `The club has reached its number of ${kind === 'athlete' ? 'athletes' : 'staff members'}`,
    });
  }

  /**
   * Before a member changes role: moving between athletes and staff is one
   * more member of the other kind.
   */
  async assertRoleChangeHasRoom(
    clubId: number,
    userId: number,
    newRole: ClubRole,
  ): Promise<void> {
    const member = await this.prisma.clubMember.findUnique({
      where: { clubId_userId: { clubId, userId } },
      select: { role: true },
    });
    if (!member) return;
    const kindOf = (role: ClubRole): ClubMemberKind =>
      role === ClubRole.ATHLETE ? 'athlete' : 'staff';
    if (kindOf(member.role) === kindOf(newRole)) return;
    await this.assertClubHasRoom(clubId, kindOf(newRole));
  }

  /** Every feature for the user, as the app reads it */
  async accessMap(userId: number): Promise<FeatureAccessMap> {
    const billingEnabled = this.stripeService.billingEnabled;
    const perks = billingEnabled ? await this.perksOf(userId) : NO_PERKS;
    // Staff of a club whose owner has the coach tools get them there: the
    // app shows them unlocked, the API checks each athlete
    if (billingEnabled && !perks.coachTools) {
      perks.coachTools = await this.canAsCoach(userId, Feature.COACH_COLUMNS);
    }
    return featureAccessMap({ billingEnabled, perks, now: this.now() });
  }

  /**
   * AI on the instance keys (FeatureName): a matter of hostedAi, not of the
   * perks of FEATURES.
   */
  async canAccessFeature(
    userId: number,
    featureName: FeatureName,
  ): Promise<boolean> {
    switch (featureName) {
      case FeatureName.AI_GENERATION:
      case FeatureName.AI_RPE_QUESTIONS:
        return await this.subscriptionService.hasAIFeaturesAccess(userId);
      default:
        return false;
    }
  }

  /**
   * Check if athlete or their coach can access a specific feature
   * Returns true if either the athlete or any of their coaches has access
   */
  async canAccessFeatureForAthlete(
    athleteId: number,
    featureName: FeatureName,
  ): Promise<boolean> {
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: athleteId },
      include: {
        user: true,
        coachAthletes: {
          include: {
            user: true,
          },
        },
      },
    });

    if (!athlete) {
      return false;
    }

    if (await this.canAccessFeature(athlete.userId, featureName)) {
      return true;
    }

    for (const coachAthlete of athlete.coachAthletes) {
      if (await this.canAccessFeature(coachAthlete.userId, featureName)) {
        return true;
      }
    }

    return false;
  }

  /** The instance sells plans: limits apply */
  get billingEnabled(): boolean {
    return this.stripeService.billingEnabled;
  }

  /**
   * Get max athletes for user
   */
  async getMaxAthletes(userId: number): Promise<number | null> {
    return await this.subscriptionService.getMaxAthletesForUser(userId);
  }

  /**
   * Before linking a coach and one more athlete: passes, starts the coach's
   * trial at the free limit, or throws ATHLETE_LIMIT_REACHED. A pair already
   * linked (through a club, say) is no new athlete and always passes.
   */
  async assertCanAddAthlete(userId: number, athleteId?: number): Promise<void> {
    const { trialStarted } = await this.subscriptionService.admitAthlete(
      userId,
      new Date(),
      athleteId,
    );
    if (trialStarted) {
      await this.analytics?.capture(userId, 'coach_trial_started', {
        automatic: true,
      });
    }
    await this.startCoachToolsPreview(userId, 'athlete');
  }

  /** The coach tools preview, at the coach's first athlete (real or demo) */
  async startCoachToolsPreview(
    userId: number,
    source: 'athlete' | 'demo',
  ): Promise<void> {
    if (await this.subscriptionService.startCoachToolsPreview(userId)) {
      await this.analytics?.capture(userId, 'coach_tools_preview_started', {
        source,
      });
    }
  }
}

export { clubPlanRuns };

export function featureLockedException(feature: Feature): ForbiddenException {
  return new ForbiddenException({
    statusCode: 403,
    code: FEATURE_LOCKED_ERROR,
    feature,
    message: `Feature '${feature}' is a Supporter perk`,
  });
}
