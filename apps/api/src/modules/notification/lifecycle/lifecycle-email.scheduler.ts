import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';

import {
  BillingInterval,
  LifecycleEmailKind,
  Prisma,
  SubscriptionPlan,
  SubscriptionStatus,
} from '@openathlete/database';
import {
  ApiEnvSchemaType,
  COACH_TRIAL_DAYS,
  EmailLanguage,
  FREE_PLAN_MAX_ATHLETES,
  ONCE_PAYMENT_MONTHS,
  Offer,
  BillingInterval as OfferInterval,
  TERMS_OF_SALE_VERSION,
  isPaidPlan,
  supportCampaignWindow,
  tierPrices,
} from '@openathlete/shared';

import { maskEmail } from 'src/common/utils/mask-email';
import { validTimeZone, zonedClock } from 'src/common/utils/time-zone';
import {
  AnalyticsService,
  stableUuid,
} from 'src/modules/analytics/analytics.service';
import { hrMaxSuggestion } from 'src/modules/core/helpers/hr-max-suggestion';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import {
  garminLegacyUntil,
  isGarminLegacyAccount,
} from 'src/modules/providers-sync/garmin-legacy';
import { termsOfSaleUrl } from 'src/modules/subscription/services/checkout-terms';
import { oncePaymentLapsed } from 'src/modules/subscription/services/once-payment';
import { StripeService } from 'src/modules/subscription/services/stripe.service';
import { TransparencyService } from 'src/modules/subscription/services/transparency.service';

import { providerName } from '../emails/core/format';
import { formatEuros } from '../emails/core/format';
import { EmailFooter } from '../emails/core/layout';
import { buildCoachInviteEmail } from '../emails/templates/lifecycle/coach-invite.template';
import { buildCoachQuestionEmail } from '../emails/templates/lifecycle/coach-question.template';
import { buildCoachStartEmail } from '../emails/templates/lifecycle/coach-start.template';
import type {
  LifecycleEmail,
  LifecycleEmailProps,
} from '../emails/templates/lifecycle/common';
import { teamSignature } from '../emails/templates/lifecycle/common';
import { buildConnectQuestionEmail } from '../emails/templates/lifecycle/connect-question.template';
import { buildConnectReminderEmail } from '../emails/templates/lifecycle/connect-reminder.template';
import { buildConnectionLostEmail } from '../emails/templates/lifecycle/connection-lost.template';
import { buildFounderAnnouncementEmail } from '../emails/templates/lifecycle/founder-announcement.template';
import { buildGarminReconnectEmail } from '../emails/templates/lifecycle/garmin-reconnect.template';
import { buildImportDoneEmail } from '../emails/templates/lifecycle/import-done.template';
import { buildMonthlyRecapEmail } from '../emails/templates/lifecycle/monthly-recap.template';
import { buildPlanNudgeEmail } from '../emails/templates/lifecycle/plan-nudge.template';
import {
  SUPPORT_LETTER_REASON,
  buildSupportLetterEmail,
} from '../emails/templates/lifecycle/support-letter.template';
import { buildSupporterAskEmail } from '../emails/templates/lifecycle/supporter-ask.template';
import { buildSupporterCancelledEmail } from '../emails/templates/lifecycle/supporter-cancelled.template';
import {
  buildSupporterOnceEndedEmail,
  buildSupporterOnceEndingEmail,
} from '../emails/templates/lifecycle/supporter-once.template';
import { buildTermsUpdatedEmail } from '../emails/templates/lifecycle/terms-updated.template';
import { EmailTransportService } from '../services/email-transport.service';
import { supporterLine } from '../weekly/weekly-window';
import { campaignLink } from './campaign-link';
import { LIST_OF_KIND, LIST_REASONS, WEBSITE_LOCALES } from './email-lists';
import {
  LifecycleState,
  NextEmail,
  coachEmailOptions,
  nextLifecycleEmail,
} from './next-lifecycle-email';
import { supportLetterDelivery } from './support-letter-recipient';
import { createUnsubscribeToken } from './unsubscribe-token';

const DAY = 24 * 3_600_000;
/** A one-time payment that lasted this long was not cut short by a refund */
const ONCE_FULL_COURSE = (ONCE_PAYMENT_MONTHS * 30 - 5) * DAY;
/** The getting-started emails of a coach without athletes */
const COACH_KINDS: LifecycleEmailKind[] = [
  LifecycleEmailKind.COACH_START,
  LifecycleEmailKind.COACH_INVITE,
  LifecycleEmailKind.COACH_QUESTION,
];
const ACTIVE_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.active,
  SubscriptionStatus.trialing,
];

/**
 * Whether a subscription row gives Supporter rights now, as
 * SubscriptionService.isEntitled decides it, on the columns read here: a
 * subscription set to end still does until its period is over.
 */
function hasSupporterRights(
  subscription: {
    plan: SubscriptionPlan;
    status: SubscriptionStatus;
    provider: string | null;
    billingInterval: string | null;
    currentPeriodEnd: Date | null;
  } | null,
  now: Date,
): boolean {
  if (
    !subscription ||
    !isPaidPlan(subscription.plan) ||
    !ACTIVE_STATUSES.includes(subscription.status)
  ) {
    return false;
  }
  const endsWithItsPeriod =
    subscription.provider === 'apple' ||
    subscription.provider === 'google' ||
    subscription.billingInterval === BillingInterval.once;
  return (
    !endsWithItsPeriod ||
    (subscription.currentPeriodEnd !== null &&
      subscription.currentPeriodEnd > now)
  );
}

const userSelect = {
  userId: true,
  email: true,
  firstName: true,
  language: true,
  timeZone: true,
  createdAt: true,
  emailTips: true,
  emailRecap: true,
  emailWeekly: true,
  emailNewsConsentAt: true,
  onboardingRoles: true,
  coachTeamSize: true,
  coachCurrentTool: true,
  migrationHelpRequestedAt: true,
  onboardingPlatform: true,
  athlete: {
    select: {
      athleteId: true,
      providerAccounts: {
        select: {
          providerAccountId: true,
          provider: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          fullImportCompletedAt: true,
          disconnectedByUser: true,
          oauthClientId: true,
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  },
  subscription: {
    select: {
      subscriptionId: true,
      plan: true,
      status: true,
      cancelAtPeriodEnd: true,
      updatedAt: true,
      isFounder: true,
      currentPeriodStart: true,
      currentPeriodEnd: true,
      billingInterval: true,
      provider: true,
    },
  },
  lifecycleEmails: { select: { kind: true, ref: true, sentAt: true } },
} satisfies Prisma.UserSelect;

type Candidate = Prisma.UserGetPayload<{ select: typeof userSelect }> & {
  athlete: NonNullable<
    Prisma.UserGetPayload<{ select: typeof userSelect }>['athlete']
  >;
};

/** The day the terms of sale in force went online: their version is a date */
const TERMS_OF_SALE_SINCE = new Date(`${TERMS_OF_SALE_VERSION}T00:00:00Z`);

/** First day of the UTC month `offset` months from the one of `date` */
function monthStart(date: Date, offset = 0) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1),
  );
}

function monthKey(date: Date) {
  return date.toISOString().slice(0, 7);
}

/**
 * Sends the onboarding, recap and news emails, each when the user's
 * situation calls for it (see nextLifecycleEmail). Off unless the instance
 * sends email and EMAIL_SIGNATURE names who writes them.
 */
@Injectable()
export class LifecycleEmailScheduler {
  private readonly logger = new Logger(LifecycleEmailScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly transport: EmailTransportService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly transparency: TransparencyService,
    private readonly stripe: StripeService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  @Cron('17 * * * *')
  async sendLifecycleEmails(now = new Date()): Promise<number> {
    const signature = this.config.get('EMAIL_SIGNATURE');
    if (!signature || !this.transport.isEnabled()) return 0;

    // Onboarded accounts only: robots that sign up never finish onboarding
    const users = (await this.prisma.user.findMany({
      where: { onboardingCompleted: true, athlete: { isNot: null } },
      select: userSelect,
    })) as Candidate[];
    if (users.length === 0) return 0;

    const facts = await this.loadFacts(
      users.map((user) => user.athlete.athleteId),
      users
        .filter((user) => user.onboardingRoles.includes('COACH'))
        .map((user) => user.userId),
      now,
    );
    const billingEnabled = Boolean(this.config.get('STRIPE_SECRET_KEY'));

    let sent = 0;
    for (const user of users) {
      const state = this.stateOf(user, facts, now, billingEnabled);
      const next = nextLifecycleEmail(state);
      if (!next) continue;
      if (await this.send(user, state, next, signature, now)) sent++;
    }
    if (sent > 0) this.logger.log(`Sent ${sent} lifecycle emails`);
    return sent;
  }

  private async loadFacts(athleteIds: number[], coachIds: number[], now: Date) {
    const athleteId = { in: athleteIds };
    const previousMonth = monthStart(now, -1);
    const [activities, planned, races, lastMonth, coached] = await Promise.all([
      this.prisma.event.groupBy({
        by: ['athleteId'],
        where: { athleteId, type: 'ACTIVITY' },
        _count: { _all: true },
      }),
      this.prisma.event.groupBy({
        by: ['athleteId'],
        where: { athleteId, type: 'TRAINING' },
        _count: { _all: true },
      }),
      this.prisma.event.groupBy({
        by: ['athleteId'],
        where: { athleteId, type: 'COMPETITION', startDate: { gt: now } },
        _count: { _all: true },
      }),
      this.prisma.event.groupBy({
        by: ['athleteId'],
        where: {
          athleteId,
          type: 'ACTIVITY',
          startDate: { gte: previousMonth, lt: monthStart(now) },
        },
        _count: { _all: true },
      }),
      // A demo athlete is no athlete of theirs; an invitation is no link
      this.prisma.coachAthlete.groupBy({
        by: ['userId'],
        where: {
          userId: { in: coachIds },
          athlete: { user: { demoOwnerId: null } },
        },
        _count: { _all: true },
      }),
    ]);
    const byAthlete = (
      rows: { athleteId: number | null; _count: { _all: number } }[],
    ) => new Map(rows.map((row) => [row.athleteId, row._count._all]));
    return {
      activities: byAthlete(activities),
      planned: byAthlete(planned),
      races: byAthlete(races),
      lastMonth: byAthlete(lastMonth),
      coached: new Map(coached.map((row) => [row.userId, row._count._all])),
      previousMonth: monthKey(previousMonth),
    };
  }

  private stateOf(
    user: Candidate,
    facts: Awaited<ReturnType<LifecycleEmailScheduler['loadFacts']>>,
    now: Date,
    billingEnabled: boolean,
  ): LifecycleState {
    const { date, hour } = zonedClock(now, validTimeZone(user.timeZone));
    const athleteId = user.athlete.athleteId;
    const subscription = user.subscription;
    // Coach and Coach Pro include Supporter: one paid plan or another
    const supporter = subscription != null && isPaidPlan(subscription.plan);
    // A one-time payment has its own end and its own emails: it is never
    // "cancelled", and it stops giving rights with its months, whatever
    // its status says until the job that settles it passes
    const once =
      supporter && subscription.billingInterval === BillingInterval.once
        ? subscription
        : null;
    const isSupporter =
      supporter &&
      ACTIVE_STATUSES.includes(subscription.status) &&
      !subscription.cancelAtPeriodEnd &&
      !oncePaymentLapsed(subscription, now);
    const cancelled =
      supporter &&
      !once &&
      (subscription.cancelAtPeriodEnd ||
        subscription.status === SubscriptionStatus.canceled);

    return {
      now,
      localHour: hour,
      localDay: Number(date.slice(8, 10)),
      localWeekday: new Date(`${date}T00:00:00Z`).getUTCDay(),
      createdAt: user.createdAt,
      emailTips: user.emailTips,
      emailRecap: user.emailRecap,
      emailWeekly: user.emailWeekly,
      newsConsent: user.emailNewsConsentAt !== null,
      billingEnabled,
      isSupporter,
      isFounder: Boolean(subscription?.isFounder),
      // Whoever paid for the period they are in before this version went
      // online accepted an older one
      // ...and a one-time payment has no renewal for a new version to govern
      termsUpdate:
        !once &&
        // Deployed ahead of the day it is dated: not online for them yet
        now >= TERMS_OF_SALE_SINCE &&
        subscription?.currentPeriodStart &&
        subscription.currentPeriodStart < TERMS_OF_SALE_SINCE
          ? TERMS_OF_SALE_VERSION
          : null,
      providers: user.athlete.providerAccounts.map((account) => ({
        ...account,
        // The email gives the last day: none goes out before one is set,
        // which leaves time to try the move on the instance first
        needsReconnect:
          garminLegacyUntil(this.config) !== null &&
          isGarminLegacyAccount(account, this.config),
      })),
      activityCount: facts.activities.get(athleteId) ?? 0,
      plannedCount: facts.planned.get(athleteId) ?? 0,
      hasUpcomingRace: (facts.races.get(athleteId) ?? 0) > 0,
      previousMonthActivityCount: facts.lastMonth.get(athleteId) ?? 0,
      previousMonth: facts.previousMonth,
      cancellation: cancelled
        ? {
            subscriptionId: subscription.subscriptionId,
            at: subscription.updatedAt,
          }
        : null,
      oncePayment:
        once?.currentPeriodEnd && once.currentPeriodStart
          ? {
              endsAt: once.currentPeriodEnd,
              ranItsCourse:
                once.currentPeriodEnd.getTime() -
                  once.currentPeriodStart.getTime() >=
                ONCE_FULL_COURSE,
            }
          : null,
      supportLetter: this.supportLetterFor(user, date, now, billingEnabled),
      // Every account holds both roles: what they said at the onboarding
      // decides, and accounts from before it was kept train
      trains:
        user.onboardingRoles.length === 0 ||
        user.onboardingRoles.includes('ATHLETE'),
      coach: user.onboardingRoles.includes('COACH')
        ? {
            athleteCount: facts.coached.get(user.userId) ?? 0,
            teamSize: user.coachTeamSize,
            tool: user.coachCurrentTool,
            helpRequested: user.migrationHelpRequestedAt !== null,
          }
        : null,
      platform: user.onboardingPlatform,
      migrationHelp: Boolean(this.migrationHelpEmail()),
      sent: user.lifecycleEmails,
    };
  }

  /**
   * The campaign's letter for this person on their local day: out, an
   * account old enough, no Supporter rights, and a list to get it from.
   */
  private supportLetterFor(
    user: Candidate,
    today: string,
    now: Date,
    billingEnabled: boolean,
  ): LifecycleState['supportLetter'] {
    if (!billingEnabled) return null;
    const delivery = supportLetterDelivery(
      supportCampaignWindow(
        this.config.get('SUPPORT_CAMPAIGN_START') || undefined,
        this.config.get('SUPPORT_CAMPAIGN_END') || undefined,
      ),
      today,
      {
        createdOn: zonedClock(user.createdAt, validTimeZone(user.timeZone))
          .date,
        hasSupporterRights: hasSupporterRights(user.subscription, now),
        newsConsent: user.emailNewsConsentAt !== null,
        emailRecap: user.emailRecap,
      },
      String(this.config.get('SUPPORT_LETTER_INCLUDE_RECAP')) === 'true',
    );
    return delivery.list && { year: delivery.year, list: delivery.list };
  }

  /** Claims the email, then sends it; gives the claim back if sending fails */
  private async send(
    user: Candidate,
    state: LifecycleState,
    next: NextEmail,
    personalSignature: string,
    now: Date,
  ): Promise<boolean> {
    const language = user.language as EmailLanguage;
    // A coach's first emails are signed by the person who answers them, on
    // an instance whose team helps coaches move; by its team otherwise
    const coachEmail = COACH_KINDS.includes(next.kind);
    const team = coachEmail && !state.migrationHelp;
    const signature = team
      ? teamSignature(language, this.instanceName())
      : personalSignature;
    const replyTo = coachEmail ? this.migrationHelpEmail() : undefined;
    // The API and the worker both run this job: the unique row decides
    const claim = await this.prisma.lifecycleEmail
      .create({
        data: {
          userId: user.userId,
          kind: next.kind,
          ref: next.ref,
          sentAt: now,
        },
        select: { lifecycleEmailId: true },
      })
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          return null;
        }
        throw error;
      });
    if (!claim) return false;

    try {
      const email = await this.build(
        user,
        state,
        next,
        language,
        signature,
        now,
      );
      const list = next.list ?? LIST_OF_KIND[next.kind];
      const token = list
        ? createUnsubscribeToken(
            this.config.get('JWT_SECRET_KEY'),
            user.userId,
            list,
          )
        : null;
      await this.transport.send({
        to: user.email,
        subject: email.subject,
        html: email.html,
        text: email.text,
        kind: `lifecycle_${next.kind}`,
        idempotencyKey: `openathlete-lifecycle-${claim.lifecycleEmailId}`,
        senderName: team ? this.instanceName() : this.senderName(signature),
        ...(replyTo && { replyTo }),
        headers: token
          ? {
              'List-Unsubscribe': `<${this.apiUrl()}/emails/unsubscribe?token=${token}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            }
          : undefined,
      });
      // Measures which emails bring people back, next to the app's events
      await this.analytics?.capture(
        user.userId,
        'lifecycle_email_sent',
        { kind: next.kind },
        { uuid: stableUuid(`lifecycle_email:${claim.lifecycleEmailId}`) },
      );
      return true;
    } catch (error) {
      await this.prisma.lifecycleEmail.delete({
        where: { lifecycleEmailId: claim.lifecycleEmailId },
      });
      this.logger.error(
        `Could not send ${next.kind} to ${maskEmail(user.email)}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  private async build(
    user: Candidate,
    state: LifecycleState,
    next: NextEmail,
    language: EmailLanguage,
    signature: string,
    now: Date,
  ): Promise<LifecycleEmail> {
    const appUrl = this.config.get('APP_URL').replace(/\/$/, '');
    const list = next.list ?? LIST_OF_KIND[next.kind];
    const footer: EmailFooter = list
      ? {
          kind: 'list',
          // The letter says why it came itself, whichever list carries it
          reason:
            next.kind === LifecycleEmailKind.SUPPORT_LETTER
              ? SUPPORT_LETTER_REASON[language]
              : LIST_REASONS[list][language],
          unsubscribeUrl: `${appUrl}/emails/unsubscribe?token=${createUnsubscribeToken(this.config.get('JWT_SECRET_KEY'), user.userId, list)}`,
          preferencesUrl: `${appUrl}/dashboard/settings?tab=profile`,
        }
      : { kind: 'account' };
    const base: LifecycleEmailProps = {
      language,
      name: user.firstName || undefined,
      signature,
      footer,
    };
    const athleteId = user.athlete.athleteId;
    const link = (url: string) => campaignLink(url, next.kind);
    const connectionsUrl = link(`${appUrl}/dashboard/settings?tab=connectors`);
    const calendarUrl = link(`${appUrl}/dashboard/calendar`);

    switch (next.kind) {
      case LifecycleEmailKind.CONNECT_REMINDER:
        return buildConnectReminderEmail({ ...base, connectionsUrl });

      case LifecycleEmailKind.CONNECT_QUESTION:
        return buildConnectQuestionEmail(base);

      case LifecycleEmailKind.IMPORT_DONE: {
        const provider = user.athlete.providerAccounts.find(
          (p) => p.status === 'active',
        );
        const [first, total, weeks, nextRace] = await Promise.all([
          this.prisma.event.findFirst({
            where: { athleteId, type: 'ACTIVITY' },
            orderBy: { startDate: 'asc' },
            select: { startDate: true },
          }),
          this.prisma.event.count({ where: { athleteId, type: 'ACTIVITY' } }),
          this.activityTotals(
            athleteId,
            new Date(now.getTime() - 28 * DAY),
            now,
          ),
          this.nextRace(athleteId, now),
        ]);
        const hasHrMax = await this.prisma.athleteMetric.findFirst({
          where: { athleteId, type: 'HR_MAX' },
          select: { athleteMetricId: true },
        });
        const proposal = hasHrMax
          ? null
          : await hrMaxSuggestion(this.prisma, athleteId, now);
        return buildImportDoneEmail({
          ...base,
          provider: providerName(provider?.provider ?? ''),
          total,
          firstActivityAt: first?.startDate ?? now,
          lastFourWeeks: weeks,
          nextRace,
          calendarUrl,
          heartRate: proposal?.hrMax
            ? {
                hrMax: proposal.hrMax,
                sessions: proposal.sessions,
                url: link(`${appUrl}/dashboard`),
              }
            : null,
        });
      }

      case LifecycleEmailKind.PLAN_NUDGE:
        return buildPlanNudgeEmail({
          ...base,
          calendarUrl,
          plansUrl: link(
            `https://openathlete.org/${WEBSITE_LOCALES[language]}/training-plans`,
          ),
        });

      case LifecycleEmailKind.CONNECTION_LOST: {
        const account = user.athlete.providerAccounts.find(
          (p) => String(p.providerAccountId) === next.ref,
        );
        return buildConnectionLostEmail({
          ...base,
          provider: providerName(account?.provider ?? ''),
          since: account?.updatedAt ?? now,
          connectionsUrl,
        });
      }

      case LifecycleEmailKind.GARMIN_RECONNECT: {
        const until = garminLegacyUntil(this.config);
        return buildGarminReconnectEmail({
          ...base,
          until: until ? new Date(`${until}T00:00:00Z`) : null,
          connectionsUrl,
        });
      }

      case LifecycleEmailKind.MONTHLY_RECAP: {
        const start = new Date(`${next.ref}-01T00:00:00Z`);
        const end = monthStart(start, 1);
        const before = monthStart(start, -1);
        const [month, previous, longest, nextRace] = await Promise.all([
          this.activityTotals(athleteId, start, end),
          this.activityTotals(athleteId, before, start),
          this.prisma.eventActivity.findFirst({
            where: { event: { athleteId, startDate: { gte: start, lt: end } } },
            orderBy: { distance: 'desc' },
            select: { distance: true, event: { select: { name: true } } },
          }),
          this.nextRace(athleteId, now),
        ]);
        // A commercial line: only on an instance that sells, to those who
        // asked for news (CNIL), and never to someone already subscribed
        const subscribed =
          isPaidPlan(user.subscription?.plan) &&
          user.subscription != null &&
          ACTIVE_STATUSES.includes(user.subscription.status) &&
          !oncePaymentLapsed(user.subscription, now);
        const supporters =
          this.config.get('STRIPE_SECRET_KEY') &&
          user.emailNewsConsentAt !== null &&
          !subscribed
            ? supporterLine(
                await this.transparency.get(),
                link(`${appUrl}/dashboard/settings?tab=subscription`),
              )
            : null;
        return buildMonthlyRecapEmail({
          ...base,
          month: next.ref,
          previousMonth: monthKey(before),
          ...month,
          previousDistance: previous.distance,
          longest: longest
            ? { name: longest.event.name, distance: longest.distance }
            : null,
          nextRace,
          statisticsUrl: link(`${appUrl}/dashboard/statistics`),
          supporters,
        });
      }

      case LifecycleEmailKind.SUPPORTER_ASK: {
        const firstConnection =
          user.athlete.providerAccounts[0]?.createdAt ?? now;
        const [activityCount, funding] = await Promise.all([
          this.prisma.event.count({
            where: {
              athleteId,
              type: 'ACTIVITY',
              startDate: { gte: firstConnection },
            },
          }),
          this.transparency.get(),
        ]);
        return buildSupporterAskEmail({
          ...base,
          weeks: Math.floor(
            (now.getTime() - firstConnection.getTime()) / (7 * DAY),
          ),
          activityCount,
          supporters: funding.supporters.count,
          coveragePercent: funding.tiers?.[0] ?? null,
          subscriptionUrl: link(
            `${appUrl}/dashboard/settings?tab=subscription`,
          ),
        });
      }

      case LifecycleEmailKind.SUPPORTER_CANCELLED:
        return buildSupporterCancelledEmail(base);

      case LifecycleEmailKind.FOUNDER_ANNOUNCEMENT:
        return buildFounderAnnouncementEmail({
          ...base,
          subscriptionUrl: link(
            `${appUrl}/dashboard/settings?tab=subscription`,
          ),
        });

      case LifecycleEmailKind.TERMS_UPDATED:
        return buildTermsUpdatedEmail({
          ...base,
          since: TERMS_OF_SALE_SINCE,
          // ConfigService may hand back the raw string of process.env
          termsAtCheckout:
            String(this.config.get('STRIPE_CHECKOUT_TERMS_CONSENT')) === 'true',
          termsUrl: link(termsOfSaleUrl(language)),
          subscriptionUrl: link(
            `${appUrl}/dashboard/settings?tab=subscription`,
          ),
        });

      case LifecycleEmailKind.SUPPORT_LETTER: {
        // The ref is the campaign's year
        const year = Number(next.ref);
        const [activityCount, funding] = await Promise.all([
          this.prisma.event.count({
            where: {
              athleteId,
              type: 'ACTIVITY',
              startDate: { gte: new Date(Date.UTC(year, 0, 1)) },
            },
          }),
          this.transparency.get(),
        ]);
        const price = (interval: OfferInterval) =>
          formatEuros(language, tierPrices(Offer.SUPPORTER, interval)[0] ?? 0);
        return buildSupportLetterEmail({
          ...base,
          activityCount,
          coveragePercent: funding.tiers?.[0] ?? null,
          nextYear: year + 1,
          yearPrice: price(OfferInterval.YEAR),
          // Named only once it can be paid
          oncePrice: this.stripe.sellsOncePayment
            ? price(OfferInterval.ONCE)
            : null,
          subscriptionUrl: link(
            `${appUrl}/dashboard/settings?tab=subscription&source=support_letter`,
          ),
          freeAthletes: FREE_PLAN_MAX_ATHLETES,
          coachTrialDays: COACH_TRIAL_DAYS,
          coachesUrl: link(
            `https://openathlete.org${language === 'EN' ? '' : `/${WEBSITE_LOCALES[language]}`}/coaches`,
          ),
        });
      }

      case LifecycleEmailKind.SUPPORTER_ONCE_ENDING:
      case LifecycleEmailKind.SUPPORTER_ONCE_ENDED: {
        const props = {
          ...base,
          // The ref is the day the support ends
          endsOn: new Date(`${next.ref}T00:00:00Z`),
          subscriptionUrl: link(
            `${appUrl}/dashboard/settings?tab=subscription`,
          ),
        };
        return next.kind === LifecycleEmailKind.SUPPORTER_ONCE_ENDING
          ? buildSupporterOnceEndingEmail(props)
          : buildSupporterOnceEndedEmail(props);
      }

      case LifecycleEmailKind.COACH_START:
      case LifecycleEmailKind.COACH_INVITE:
      case LifecycleEmailKind.COACH_QUESTION: {
        const options = coachEmailOptions(state);
        const inviteUrl = link(`${appUrl}/dashboard/coach?open=invite`);
        const helpUrl = link(`${appUrl}/dashboard/coach?open=help`);
        if (next.kind === LifecycleEmailKind.COACH_START) {
          return buildCoachStartEmail({
            ...base,
            options,
            tool: user.coachCurrentTool,
            inviteUrl,
            importUrl: link(`${appUrl}/dashboard/migration?from=coach_email`),
            helpUrl,
            appUrl,
          });
        }
        return next.kind === LifecycleEmailKind.COACH_INVITE
          ? buildCoachInviteEmail({
              ...base,
              help: options.help,
              inviteUrl,
              helpUrl,
            })
          : buildCoachQuestionEmail({ ...base, help: options.help, helpUrl });
      }

      // Their own schedules: Mondays (WeeklyEmailService), the Coach
      // trial's days and the coach tools preview's end
      // (CoachTrialScheduler) and the yearly renewals
      // (CustomerNoticeScheduler), which also answers Stripe's webhook
      case LifecycleEmailKind.PAYMENT_FAILED:
      case LifecycleEmailKind.STORE_STILL_RENEWS:
      case LifecycleEmailKind.CHECKOUT_RECOVERY:
      case LifecycleEmailKind.SUPPORTER_RENEWAL_NOTICE:
      case LifecycleEmailKind.COACH_TRIAL_STARTED:
      case LifecycleEmailKind.COACH_TRIAL_ENDING:
      case LifecycleEmailKind.COACH_TOOLS_PREVIEW_ENDED:
      case LifecycleEmailKind.WEEKLY_RECAP:
      case LifecycleEmailKind.COACH_WEEKLY:
      case LifecycleEmailKind.RECORD:
        throw new Error(`${next.kind} is not sent from this sequence`);
    }
  }

  private async activityTotals(athleteId: number, from: Date, to: Date) {
    const totals = await this.prisma.eventActivity.aggregate({
      where: { event: { athleteId, startDate: { gte: from, lt: to } } },
      _count: { _all: true },
      _sum: { distance: true, movingTime: true, elevationGain: true },
    });
    return {
      count: totals._count._all,
      distance: totals._sum.distance ?? 0,
      movingTime: totals._sum.movingTime ?? 0,
      elevationGain: totals._sum.elevationGain ?? 0,
    };
  }

  private async nextRace(athleteId: number, now: Date) {
    const race = await this.prisma.event.findFirst({
      where: { athleteId, type: 'COMPETITION', startDate: { gt: now } },
      orderBy: { startDate: 'asc' },
      select: { name: true, startDate: true },
    });
    if (!race) return null;
    return {
      name: race.name,
      daysLeft: Math.max(
        1,
        Math.ceil((race.startDate.getTime() - now.getTime()) / DAY),
      ),
    };
  }

  /** The inbox of the team that helps coaches move; unset when self-hosted */
  private migrationHelpEmail(): string | undefined {
    return this.config.get('MIGRATION_HELP_NOTIFY_EMAIL') || undefined;
  }

  private instanceName() {
    return this.config.get('EMAIL_FROM_NAME') || 'OpenAthlete';
  }

  /** The person who signs, then the instance's sender name */
  private senderName(signature: string) {
    const instance = this.instanceName();
    return instance.includes(signature)
      ? instance
      : `${signature} · ${instance}`;
  }

  private apiUrl() {
    return (
      this.config.get('API_PUBLIC_URL') ?? `${this.config.get('APP_URL')}/api`
    ).replace(/\/$/, '');
  }
}
