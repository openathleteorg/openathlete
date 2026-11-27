import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ApiEnvSchemaType,
  SupportCampaignDto,
  SupportCampaignWindow,
  showsSupportCampaignBanner,
  supportCampaignPhase,
  supportCampaignWindow,
} from '@openathlete/shared';

import { validTimeZone, zonedClock } from 'src/common/utils/time-zone';

import { PrismaService } from '../../prisma/services/prisma.service';
import { StripeService } from './stripe.service';
import { SubscriptionService } from './subscription.service';
import { TransparencyService } from './transparency.service';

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
      select: { timeZone: true, supportCampaignDismissedAt: true },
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
    return {
      phase,
      coveragePercent: await this.coveragePercent(),
      banner: showsSupportCampaignBanner(window, today, dismissedOn),
    };
  }
}
