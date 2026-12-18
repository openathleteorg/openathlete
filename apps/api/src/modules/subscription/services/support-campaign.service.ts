import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ApiEnvSchemaType,
  SUPPORT_BANNER_MIN_ACCOUNT_AGE_DAYS,
  SUPPORT_LETTER_MIN_ACCOUNT_AGE_DAYS,
  SupportCampaignDto,
  SupportCampaignWindow,
  SupporterValueCardDto,
  owedSupportLetter,
  showsSupportCampaignBanner,
  supportCampaignPhase,
  supportCampaignWindow,
  supportLetterDue,
  supportLetterFrom,
} from '@openathlete/shared';

import { validTimeZone, zonedClock } from 'src/common/utils/time-zone';
import { supportLetterDelivery } from 'src/modules/notification/lifecycle/support-letter-recipient';

import { PrismaService } from '../../prisma/services/prisma.service';
import { StripeService } from './stripe.service';
import { SubscriptionService } from './subscription.service';
import {
  pendingValueMoment,
  valueMomentsReachedAt,
} from './supporter-value-moment';
import { TransparencyService } from './transparency.service';

/** The year of a campaign: the one its letter is dated, and sent once in */
export function supportLetterYear(window: SupportCampaignWindow): number {
  return Number(window.start.slice(0, 4));
}

/**
 * The support campaign of the hosted instance: who sees it today, and what
 * it shows. Off unless the instance sells subscriptions and both
 * SUPPORT_CAMPAIGN_START and SUPPORT_CAMPAIGN_END are set.
 */
@Injectable()
export class SupportCampaignService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SupportCampaignService.name);

  constructor(
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly prisma: PrismaService,
    private readonly stripeService: StripeService,
    private readonly subscriptionService: SubscriptionService,
    private readonly transparency: TransparencyService,
  ) {}

  /** Says so at boot when the campaign's days are set but unusable */
  onApplicationBootstrap(): void {
    const start = this.config.get('SUPPORT_CAMPAIGN_START');
    const end = this.config.get('SUPPORT_CAMPAIGN_END');
    if ((start || end) && !supportCampaignWindow(start, end)) {
      this.logger.error(
        'The support campaign is off: SUPPORT_CAMPAIGN_START and SUPPORT_CAMPAIGN_END must both be days (YYYY-MM-DD), the start first',
      );
    }
  }

  /** The campaign's local days, or null when none is configured */
  window(): SupportCampaignWindow | null {
    if (!this.stripeService.billingEnabled) return null;
    return supportCampaignWindow(
      this.config.get('SUPPORT_CAMPAIGN_START') || undefined,
      this.config.get('SUPPORT_CAMPAIGN_END') || undefined,
    );
  }

  /**
   * Share of the running costs the Supporters cover, in whole percent: the
   * first funding tier of the transparency page. Null when not configured.
   */
  async coveragePercent(): Promise<number | null> {
    return (await this.transparency.get()).tiers?.[0] ?? null;
  }

  /**
   * The campaign as this user sees it at `now`, in their own time zone;
   * null outside of it, and for someone who already has Supporter rights.
   */
  async stateFor(
    userId: number,
    now = new Date(),
  ): Promise<SupportCampaignDto | null> {
    const window = this.window();
    if (!window) return null;

    const user = await this.prisma.user.findUnique({
      where: { userId },
      select: {
        timeZone: true,
        createdAt: true,
        supportCampaignDismissedAt: true,
        supportLetterSeenAt: true,
      },
    });
    if (!user) return null;
    const timeZone = validTimeZone(user.timeZone);
    const today = zonedClock(now, timeZone).date;
    const phase = supportCampaignPhase(window, today);
    if (!phase) return null;

    const subscription =
      await this.subscriptionService.getOrCreateSubscription(userId);
    if (
      this.subscriptionService.entitlements(subscription, now).supporterPerks
    ) {
      return null;
    }

    const dismissedOn = user.supportCampaignDismissedAt
      ? zonedClock(user.supportCampaignDismissedAt, timeZone).date
      : null;
    const day = (date: Date | null) =>
      date ? zonedClock(date, timeZone).date : null;
    const createdOn = zonedClock(user.createdAt, timeZone).date;
    const owesLetter = owedSupportLetter(window, today, {
      createdOn,
      letterSeenOn: day(user.supportLetterSeenAt),
    });
    return {
      phase,
      coveragePercent: await this.coveragePercent(),
      banner: showsSupportCampaignBanner(window, today, dismissedOn, createdOn),
      letter: owesLetter
        ? {
            activities: await this.activitiesOfYear(userId, today),
            nextYear: supportLetterYear(window) + 1,
          }
        : null,
    };
  }

  /**
   * The support card after a moment of value, for this user at `now`: on
   * an instance that sells subscriptions, never during a campaign (in the
   * user's time zone) nor to someone with Supporter rights.
   */
  async valueCardFor(
    userId: number,
    now = new Date(),
  ): Promise<SupporterValueCardDto | null> {
    if (!this.stripeService.billingEnabled) return null;
    const user = await this.prisma.user.findUnique({
      where: { userId },
      select: { timeZone: true, createdAt: true, supporterValueCardAt: true },
    });
    if (!user) return null;
    const today = zonedClock(now, validTimeZone(user.timeZone)).date;
    if (supportCampaignPhase(this.window(), today)) return null;

    const subscription =
      await this.subscriptionService.getOrCreateSubscription(userId);
    if (
      this.subscriptionService.entitlements(subscription, now).supporterPerks
    ) {
      return null;
    }

    const moment = pendingValueMoment({
      now,
      lastCardAt: user.supporterValueCardAt,
      reachedAt: await valueMomentsReachedAt(
        this.prisma,
        userId,
        user.createdAt,
        now,
      ),
    });
    return moment
      ? { moment, coveragePercent: await this.coveragePercent() }
      : null;
  }

  /** Activities of the user since 1 January (UTC) of the year of `today` */
  activitiesOfYear(userId: number, today: string): Promise<number> {
    return this.prisma.event.count({
      where: {
        athlete: { userId },
        type: 'ACTIVITY',
        startDate: { gte: new Date(`${today.slice(0, 4)}-01-01T00:00:00Z`) },
      },
    });
  }

  /**
   * What this account would see of the campaign at `now`, line by line,
   * with the reason for whatever it would not: for `campaign-preview`,
   * before a campaign and when someone asks why they got nothing.
   */
  async preview(userId: number, now = new Date()): Promise<string[]> {
    if (!this.stripeService.billingEnabled) {
      return ['No campaign: this instance does not sell subscriptions.'];
    }
    const window = this.window();
    if (!window) {
      return [
        'No campaign: set SUPPORT_CAMPAIGN_START and SUPPORT_CAMPAIGN_END (YYYY-MM-DD).',
      ];
    }
    const user = await this.prisma.user.findUnique({
      where: { userId },
      select: {
        timeZone: true,
        createdAt: true,
        emailRecap: true,
        emailNewsConsentAt: true,
        supportCampaignDismissedAt: true,
        supportLetterSeenAt: true,
        lifecycleEmails: {
          where: { kind: 'SUPPORT_LETTER' },
          orderBy: { sentAt: 'desc' },
          take: 1,
          select: { ref: true, sentAt: true },
        },
      },
    });
    if (!user) return ['No such account.'];

    const timeZone = validTimeZone(user.timeZone);
    const day = (date: Date | null) =>
      date ? zonedClock(date, timeZone).date : null;
    const today = zonedClock(now, timeZone).date;
    const letterFrom = supportLetterFrom(window);
    const phase = supportCampaignPhase(window, today);
    const coverage = await this.coveragePercent();
    const subscription =
      await this.subscriptionService.getOrCreateSubscription(userId);
    const supporter = this.subscriptionService.entitlements(
      subscription,
      now,
    ).supporterPerks;
    const createdOn = zonedClock(user.createdAt, timeZone).date;
    const seenOn = day(user.supportLetterSeenAt);

    const lines = [
      `Campaign: ${window.start} to ${window.end}${letterFrom ? `, letter from ${letterFrom}` : ', too short for a letter'}`,
      `Today for this account: ${today} (${timeZone})${phase ? '' : ', outside the campaign'}`,
      `Costs covered: ${coverage === null ? 'not configured (TRANSPARENCY_TIER_1_EUR)' : `${coverage}%`}`,
      `Supporter rights: ${supporter ? 'yes' : 'no'}`,
    ];
    const notNow = !phase
      ? 'outside the campaign'
      : supporter
        ? 'has Supporter rights'
        : null;

    const closedOn = day(user.supportCampaignDismissedAt);
    const banner =
      notNow ??
      (showsSupportCampaignBanner(window, today, closedOn, createdOn)
        ? null
        : showsSupportCampaignBanner(window, today, closedOn)
          ? `account created on ${createdOn}, less than ${SUPPORT_BANNER_MIN_ACCOUNT_AGE_DAYS} days ago`
          : `closed on ${closedOn}`);
    lines.push(
      `Banner: ${banner ? `not shown (${banner})` : `shown (${phase})`}`,
    );

    const tooRecent = `account created on ${createdOn}, less than ${SUPPORT_LETTER_MIN_ACCOUNT_AGE_DAYS} days ago`;
    const notOut = !supportLetterDue(window, today)
      ? letterFrom
        ? `the letter is out from ${letterFrom}`
        : 'this campaign has no letter'
      : null;
    const inApp =
      notNow ??
      notOut ??
      (owedSupportLetter(window, today, { createdOn, letterSeenOn: seenOn })
        ? null
        : owedSupportLetter(window, today, { createdOn, letterSeenOn: null })
          ? `already seen on ${seenOn}`
          : tooRecent);
    lines.push(
      inApp
        ? `Letter in the app: not shown (${inApp})`
        : `Letter in the app: shown at the next visit on the web or in the iOS app, with ${await this.activitiesOfYear(userId, today)} activities this year`,
    );

    const [sent] = user.lifecycleEmails;
    const delivery = supportLetterDelivery(
      window,
      today,
      {
        createdOn,
        hasSupporterRights: supporter,
        newsConsent: user.emailNewsConsentAt !== null,
        emailRecap: user.emailRecap,
      },
      String(this.config.get('SUPPORT_LETTER_INCLUDE_RECAP')) === 'true',
    );
    const byEmail =
      sent?.ref === String(supportLetterYear(window))
        ? `already sent on ${day(sent.sentAt)}`
        : delivery.list
          ? null
          : {
              'no-campaign': 'no campaign',
              'not-due': notOut ?? tooRecent,
              supporter: 'has Supporter rights',
              'no-list':
                'on neither list: did not ask for news, and the recap is off or SUPPORT_LETTER_INCLUDE_RECAP is not "true"',
            }[delivery.reason];
    lines.push(
      byEmail
        ? `Letter by email: not sent (${byEmail})`
        : `Letter by email: to be sent, from the "${delivery.list}" list, between 8:00 and 21:00 their time`,
    );
    return lines;
  }
}
