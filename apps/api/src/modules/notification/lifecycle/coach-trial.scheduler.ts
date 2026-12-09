import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';

import { LifecycleEmailKind, Prisma } from '@openathlete/database';
import {
  ApiEnvSchemaType,
  BillingInterval,
  COACH_TOOLS_PREVIEW_DAYS,
  COACH_TRIAL_DAYS,
  COACH_TRIAL_ENTITLEMENTS,
  EmailLanguage,
  FREE_PLAN_MAX_ATHLETES,
  Offer,
  tierPrices,
} from '@openathlete/shared';

import { maskEmail } from 'src/common/utils/mask-email';
import {
  AnalyticsService,
  stableUuid,
} from 'src/modules/analytics/analytics.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { StripeService } from 'src/modules/subscription/services/stripe.service';
import { SubscriptionService } from 'src/modules/subscription/services/subscription.service';

import { formatEuros } from '../emails/core/format';
import { buildCoachToolsPreviewEndedEmail } from '../emails/templates/lifecycle/coach-tools-preview.template';
import {
  buildCoachTrialEndingEmail,
  buildCoachTrialStartedEmail,
} from '../emails/templates/lifecycle/coach-trial.template';
import { EmailTransportService } from '../services/email-transport.service';
import { campaignLink } from './campaign-link';
import { coachTrialEmail } from './coach-trial-email';

const HOUR = 60 * 60 * 1000;

/** How long after its end the preview's end is still worth an email */
const PREVIEW_ENDED_WITHIN = 3 * 24 * HOUR;

const TRIAL_KINDS = [
  LifecycleEmailKind.COACH_TRIAL_STARTED,
  LifecycleEmailKind.COACH_TRIAL_ENDING,
];

/**
 * The Coach trial over time: its two emails, and the event of a trial that
 * ended without a subscription. The coach tools preview too: the event and
 * the email of its end. Its own job, not the lifecycle sequence:
 * that one writes to athletes, and many coaches have no athlete profile.
 */
@Injectable()
export class CoachTrialScheduler {
  private readonly logger = new Logger(CoachTrialScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly transport: EmailTransportService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly subscriptions: SubscriptionService,
    private readonly stripe: StripeService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  @Cron('47 * * * *')
  async run(now = new Date()): Promise<void> {
    if (!this.stripe.billingEnabled) return;
    try {
      await this.reportExpired(now);
      await this.reportPreviewsEnded(now);
      await this.sendEmails(now);
      await this.sendPreviewEndedEmails(now);
    } catch (error) {
      this.logger.error(
        `Coach trials: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /**
   * Trials that ended during the last full hour, for whoever did not take
   * a plan. Hour by hour, so no trial is reported twice; the stable id
   * covers the API and the worker running this together.
   */
  async reportExpired(now: Date): Promise<number> {
    const to = new Date(Math.floor(now.getTime() / HOUR) * HOUR);
    const from = new Date(to.getTime() - HOUR);
    const ended = await this.subscriptions.coachTrialsEndedBetween(from, to);
    let reported = 0;
    for (const subscription of ended) {
      if (this.subscriptions.entitlements(subscription, now).coachTools) {
        continue;
      }
      await this.analytics?.capture(
        subscription.userId,
        'coach_trial_expired',
        {
          athletes: await this.subscriptions.coachedAthletes(
            subscription.userId,
          ),
        },
        {
          uuid: stableUuid(
            `coach_trial_expired:${subscription.subscriptionId}`,
          ),
        },
      );
      reported++;
    }
    return reported;
  }

  /**
   * Previews that ended during the last full hour, as reportExpired does,
   * with whether the coach kept the tools (a plan, the trial).
   */
  async reportPreviewsEnded(now: Date): Promise<number> {
    const to = new Date(Math.floor(now.getTime() / HOUR) * HOUR);
    const from = new Date(to.getTime() - HOUR);
    const ended = await this.subscriptions.coachToolsPreviewsEndedBetween(
      from,
      to,
    );
    for (const subscription of ended) {
      await this.analytics?.capture(
        subscription.userId,
        'coach_tools_preview_ended',
        {
          athletes: await this.subscriptions.coachedAthletes(
            subscription.userId,
          ),
          kept_coach_tools: this.subscriptions.entitlements(subscription, now)
            .coachTools,
        },
        {
          uuid: stableUuid(
            `coach_tools_preview_ended:${subscription.subscriptionId}`,
          ),
        },
      );
    }
    return ended.length;
  }

  /**
   * The end of the preview, once, in the days after it, to whoever has not
   * kept the coach tools some other way.
   */
  async sendPreviewEndedEmails(now = new Date()): Promise<number> {
    const signature = this.config.get('EMAIL_SIGNATURE');
    if (!signature || !this.transport.isEnabled()) return 0;

    const ended = await this.prisma.subscription.findMany({
      where: {
        coachToolsPreviewEndsAt: {
          gt: new Date(now.getTime() - PREVIEW_ENDED_WITHIN),
          lte: now,
        },
        user: {
          lifecycleEmails: {
            none: { kind: LifecycleEmailKind.COACH_TOOLS_PREVIEW_ENDED },
          },
        },
      },
      include: {
        user: {
          select: {
            userId: true,
            email: true,
            firstName: true,
            language: true,
          },
        },
      },
    });

    let sent = 0;
    for (const { user, ...subscription } of ended) {
      if (this.subscriptions.entitlements(subscription, now).coachTools) {
        continue;
      }
      const trialAvailable =
        subscription.coachTrialUsedAt === null && this.stripe.sellsCoachPlans;
      if (
        await this.send(
          user,
          LifecycleEmailKind.COACH_TOOLS_PREVIEW_ENDED,
          now,
          signature,
          now,
          trialAvailable,
        )
      ) {
        sent++;
      }
    }
    if (sent > 0) this.logger.log(`Sent ${sent} coach tools preview emails`);
    return sent;
  }

  async sendEmails(now = new Date()): Promise<number> {
    const signature = this.config.get('EMAIL_SIGNATURE');
    if (!signature || !this.transport.isEnabled()) return 0;

    const running = await this.prisma.subscription.findMany({
      where: {
        coachTrialUsedAt: { not: null },
        coachTrialEndsAt: { gt: now },
      },
      include: {
        user: {
          select: {
            userId: true,
            email: true,
            firstName: true,
            language: true,
            lifecycleEmails: {
              where: { kind: { in: TRIAL_KINDS } },
              select: { kind: true },
            },
          },
        },
      },
    });

    let sent = 0;
    for (const { user, ...subscription } of running) {
      if (!subscription.coachTrialUsedAt || !subscription.coachTrialEndsAt) {
        continue;
      }
      const kind = coachTrialEmail({
        now,
        usedAt: subscription.coachTrialUsedAt,
        endsAt: subscription.coachTrialEndsAt,
        // What they would have without the trial
        hasCoachRights: this.subscriptions.entitlements(
          {
            ...subscription,
            coachTrialEndsAt: null,
            coachToolsPreviewEndsAt: null,
          },
          now,
        ).coachTools,
        sent: user.lifecycleEmails.map(
          (email) => email.kind as 'COACH_TRIAL_STARTED' | 'COACH_TRIAL_ENDING',
        ),
      });
      if (!kind) continue;
      if (
        await this.send(
          user,
          kind,
          subscription.coachTrialEndsAt,
          signature,
          now,
        )
      ) {
        sent++;
      }
    }
    if (sent > 0) this.logger.log(`Sent ${sent} Coach trial emails`);
    return sent;
  }

  private async send(
    user: {
      userId: number;
      email: string;
      firstName: string;
      language: string;
    },
    kind:
      | 'COACH_TRIAL_STARTED'
      | 'COACH_TRIAL_ENDING'
      | 'COACH_TOOLS_PREVIEW_ENDED',
    endsAt: Date,
    signature: string,
    now: Date,
    trialAvailable = false,
  ): Promise<boolean> {
    // The API and the worker both run this job: the unique row decides
    const claim = await this.prisma.lifecycleEmail
      .create({
        data: { userId: user.userId, kind, ref: '', sentAt: now },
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
      const language = user.language as EmailLanguage;
      const appUrl = this.config.get('APP_URL').replace(/\/$/, '');
      const price = (interval: BillingInterval) =>
        formatEuros(language, tierPrices(Offer.COACH, interval)[0] ?? 0);
      const props = {
        language,
        name: user.firstName || undefined,
        signature,
        // About the account's own rights: not a list one unsubscribes from
        footer: { kind: 'account' as const },
        endsOn: endsAt,
        freeLimit: FREE_PLAN_MAX_ATHLETES,
        coachLimit: COACH_TRIAL_ENTITLEMENTS.maxCoachedAthletes ?? 0,
        athletes: await this.subscriptions.coachedAthletes(user.userId),
        monthPrice: price(BillingInterval.MONTH),
        yearPrice: price(BillingInterval.YEAR),
        plansUrl: campaignLink(
          `${appUrl}/dashboard/settings?tab=subscription&source=${kind === 'COACH_TOOLS_PREVIEW_ENDED' ? 'coach_tools_preview_email' : 'coach_trial_email'}`,
          kind,
        ),
      };
      const email =
        kind === 'COACH_TOOLS_PREVIEW_ENDED'
          ? buildCoachToolsPreviewEndedEmail({
              ...props,
              days: COACH_TOOLS_PREVIEW_DAYS,
              trialAvailable,
              trialDays: COACH_TRIAL_DAYS,
            })
          : kind === 'COACH_TRIAL_STARTED'
            ? buildCoachTrialStartedEmail(props)
            : buildCoachTrialEndingEmail(props);
      const instance = this.config.get('EMAIL_FROM_NAME') || 'OpenAthlete';
      await this.transport.send({
        to: user.email,
        subject: email.subject,
        html: email.html,
        text: email.text,
        kind: `lifecycle_${kind}`,
        idempotencyKey: `openathlete-lifecycle-${claim.lifecycleEmailId}`,
        senderName: instance.includes(signature)
          ? instance
          : `${signature} · ${instance}`,
      });
      await this.analytics?.capture(
        user.userId,
        'lifecycle_email_sent',
        { kind },
        { uuid: stableUuid(`lifecycle_email:${claim.lifecycleEmailId}`) },
      );
      return true;
    } catch (error) {
      await this.prisma.lifecycleEmail.delete({
        where: { lifecycleEmailId: claim.lifecycleEmailId },
      });
      this.logger.error(
        `Could not send ${kind} to ${maskEmail(user.email)}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
