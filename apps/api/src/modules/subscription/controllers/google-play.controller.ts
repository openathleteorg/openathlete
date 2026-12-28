import { ZodValidationPipe } from 'nestjs-zod';

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Optional,
  Post,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';

import { BillingProvider, Subscription } from '@openathlete/database';
import {
  ApiEnvSchemaType,
  AppleAccountTokenDto,
  GOOGLE_SUPPORTER_SUBSCRIPTION_ID,
  GoogleNotificationDto,
  GooglePurchaseDto,
  googleNotificationDtoSchema,
  googlePurchaseDtoSchema,
} from '@openathlete/shared';

import { SendEmailEvent } from 'src/events';
import {
  AnalyticsService,
  stableUuid,
} from 'src/modules/analytics/analytics.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { JwtUser } from '../../auth/decorators/user.decorator';
import { AuthUser } from '../../auth/decorators/user.decorator';
import { UserTypeGuard } from '../../auth/guards/user-type.guard';
import {
  GooglePlayRequestError,
  GooglePlayService,
  GoogleSubscriptionPurchase,
} from '../google/google-play.service';
import { SubscriptionService } from '../services/subscription.service';
import { billingEventProperties } from '../subscription-events';

/** HTTP statuses of the Android Publisher API for a token it does not know */
const UNKNOWN_TOKEN_STATUSES = [400, 404, 410];

// The notifications that say something of churn; the rest is bookkeeping.
// https://developer.android.com/google/play/billing/rtdn-reference
const GOOGLE_EVENTS: Record<number, string> = {
  2: 'subscription_renewed', // SUBSCRIPTION_RENEWED
  5: 'subscription_payment_failed', // SUBSCRIPTION_ON_HOLD
  6: 'subscription_payment_failed', // SUBSCRIPTION_IN_GRACE_PERIOD
  12: 'subscription_refunded', // SUBSCRIPTION_REVOKED
  13: 'subscription_canceled', // SUBSCRIPTION_EXPIRED
};

/**
 * Tells Google a purchase that gives its benefits was delivered: Google
 * refunds a subscription left unacknowledged for three days. A failure is
 * logged and tried again at the next notification or restore.
 */
async function acknowledgeIfNeeded(
  googlePlay: GooglePlayService,
  logger: Logger,
  purchaseToken: string,
  purchase: GoogleSubscriptionPurchase,
  entitled: boolean,
): Promise<void> {
  if (
    !entitled ||
    purchase.acknowledgementState !== 'ACKNOWLEDGEMENT_STATE_PENDING'
  ) {
    return;
  }
  try {
    await googlePlay.acknowledge(
      GOOGLE_SUPPORTER_SUBSCRIPTION_ID,
      purchaseToken,
    );
  } catch (error) {
    logger.error(
      `Could not acknowledge a Google Play purchase: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Reads a purchase from Google, as an HTTP answer when it cannot */
async function readPurchase(
  googlePlay: GooglePlayService,
  purchaseToken: string,
): Promise<GoogleSubscriptionPurchase | null> {
  try {
    return await googlePlay.getSubscription(purchaseToken);
  } catch (error) {
    if (!(error instanceof GooglePlayRequestError)) throw error;
    if (UNKNOWN_TOKEN_STATUSES.includes(error.status)) return null;
    // Our key, or Google: worth another try
    throw new ServiceUnavailableException('GOOGLE_PLAY_UNAVAILABLE');
  }
}

@ApiTags('Subscription')
@Controller('subscription/google')
@UseGuards(AuthGuard('jwt'), UserTypeGuard)
@ApiBearerAuth()
export class GooglePlayController {
  private readonly logger = new Logger(GooglePlayController.name);

  constructor(
    private readonly googlePlayService: GooglePlayService,
    private readonly subscriptionService: SubscriptionService,
    private readonly prisma: PrismaService,
    private readonly eventEmitter: EventEmitter2,
    private readonly configService: ConfigService<ApiEnvSchemaType, true>,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  private assertEnabled(): void {
    if (!this.googlePlayService.enabled) {
      throw new ServiceUnavailableException('PLAY_STORE_PURCHASES_DISABLED');
    }
  }

  @Get('account-token')
  @ApiOperation({
    summary: 'Get the Google Play account token',
    description:
      'The UUID the Android app passes to Google Play Billing as the obfuscated account id when buying the Supporter subscription, created on first use (the same one the iOS app passes to StoreKit). Google Play reports it with the purchase, which ties purchases and renewals to this user. 503 when Google Play purchases are not configured.',
  })
  @ApiResponse({ status: 200, description: 'The account token' })
  @ApiResponse({ status: 503, description: 'Google Play purchases are off' })
  async getAccountToken(
    @JwtUser() user: AuthUser,
  ): Promise<AppleAccountTokenDto> {
    this.assertEnabled();
    return {
      appAccountToken:
        await this.subscriptionService.getOrCreateAppleAccountToken(
          user.userId,
        ),
    };
  }

  @Post('purchases')
  @ApiOperation({
    summary: 'Record a Google Play purchase',
    description:
      "Called by the Android app after buying or restoring the Supporter subscription, with the purchase token Google Play gave it. The API reads the purchase back from Google (Android Publisher API), which is the only source it trusts, records it, and acknowledges it: Google refunds a purchase left unacknowledged for three days. The purchase must carry the user's account token, or belong to no other user.",
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        purchaseToken: { type: 'string' },
        feature: {
          type: 'string',
          description: 'After a purchase: the locked feature that led to it',
        },
        source: {
          type: 'string',
          description: 'After a purchase: where the offer was shown',
        },
      },
      required: ['purchaseToken'],
    },
  })
  @ApiResponse({ status: 201, description: 'The purchase was recorded' })
  @ApiResponse({
    status: 400,
    description:
      'INVALID_GOOGLE_PURCHASE (Google does not know the token) or UNKNOWN_GOOGLE_PRODUCT',
  })
  @ApiResponse({
    status: 403,
    description: 'GOOGLE_PURCHASE_OF_ANOTHER_ACCOUNT',
  })
  @ApiResponse({
    status: 409,
    description:
      'ALREADY_SUPPORTER: a subscription billed by another store is running',
  })
  @ApiResponse({
    status: 503,
    description:
      'Google Play purchases are off, or Google could not be reached',
  })
  async recordPurchase(
    @JwtUser() user: AuthUser,
    @Body(new ZodValidationPipe(googlePurchaseDtoSchema))
    dto: GooglePurchaseDto,
  ): Promise<{ entitled: boolean }> {
    this.assertEnabled();
    const purchase = await readPurchase(
      this.googlePlayService,
      dto.purchaseToken,
    );
    if (!purchase) throw new BadRequestException('INVALID_GOOGLE_PURCHASE');

    const before = await this.subscriptionService.getCurrentSubscription(
      user.userId,
    );
    const subscription = await this.subscriptionService.linkGooglePurchase(
      user.userId,
      dto.purchaseToken,
      purchase,
    );
    const entitled = this.subscriptionService.isEntitled(subscription);
    await acknowledgeIfNeeded(
      this.googlePlayService,
      this.logger,
      dto.purchaseToken,
      purchase,
      entitled,
    );

    const started =
      entitled && !(before && this.subscriptionService.isEntitled(before));
    if (started) {
      // Restores of a running subscription are not new ones
      this.analytics?.send(
        user.userId,
        'subscription_started',
        {
          ...billingEventProperties(subscription),
          source: dto.source ?? null,
          feature: dto.feature ?? null,
        },
        {
          uuid: stableUuid(`google:${dto.purchaseToken}`),
          set: { plan: 'SUPPORTER', store: 'google' },
        },
      );
      await this.sendConfirmationEmail(user.userId, subscription);
    } else if (
      before?.amountCents != null &&
      entitled &&
      (before.amountCents !== subscription.amountCents ||
        before.billingInterval !== subscription.billingInterval)
    ) {
      this.analytics?.send(user.userId, 'subscription_changed', {
        ...billingEventProperties(subscription),
        previous_amount_cents: before.amountCents,
        previous_interval: before.billingInterval,
      });
    }
    return { entitled };
  }

  private async sendConfirmationEmail(
    userId: number,
    subscription: Subscription,
  ): Promise<void> {
    const recipient = await this.prisma.user.findUnique({
      where: { userId },
      select: { email: true, firstName: true },
    });
    if (!recipient?.email) return;
    this.eventEmitter.emit(
      SendEmailEvent.SLUG,
      new SendEmailEvent({
        type: 'subscription-confirmation',
        to: recipient.email,
        params: {
          name: recipient.firstName || undefined,
          subscription_settings_url: `${this.configService.get('APP_URL')}/dashboard/settings?tab=subscription`,
          amount_cents: subscription.amountCents ?? undefined,
          interval: subscription.billingInterval ?? undefined,
        },
      }),
    );
  }
}

@ApiTags('Subscription')
@SkipThrottle()
@Controller('subscription/google/notifications')
export class GoogleNotificationsController {
  private readonly logger = new Logger(GoogleNotificationsController.name);

  constructor(
    private readonly googlePlayService: GooglePlayService,
    private readonly subscriptionService: SubscriptionService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Google Play Real-time developer notifications',
    description:
      "Receives Google Play's notifications about subscriptions (renewals, cancellations, billing problems, expirations, revocations), pushed by Cloud Pub/Sub. The push must carry an OIDC token Google signed for GOOGLE_PLAY_RTDN_AUDIENCE. A notification is only a hint: the purchase it names is read again from Google, and the subscription it belongs to is updated from that. Notifications about purchases the Android app has not recorded yet, or about another app, are acknowledged and skipped.",
  })
  @ApiResponse({ status: 200, description: 'Notification processed' })
  @ApiResponse({ status: 401, description: 'Not a push Google signed for us' })
  @ApiResponse({
    status: 503,
    description:
      'Google Play purchases are off, or Google could not be reached (Pub/Sub retries)',
  })
  async handleNotification(
    @Headers('authorization') authorization: string | undefined,
    @Body(new ZodValidationPipe(googleNotificationDtoSchema))
    dto: GoogleNotificationDto,
  ): Promise<{ received: true }> {
    await this.googlePlayService.verifyPush(authorization);

    const notification = this.googlePlayService.readNotification(
      dto.message.data,
    );
    const type = notification?.subscriptionNotification?.notificationType;
    const purchaseToken =
      notification?.subscriptionNotification?.purchaseToken ??
      notification?.voidedPurchaseNotification?.purchaseToken;
    if (!notification || !purchaseToken) {
      // Another app's, a test from the Play Console, or a kind not handled:
      // answered so that Pub/Sub stops sending it
      this.logger.log(
        notification?.testNotification
          ? 'Google Play test notification received'
          : 'Google Play notification skipped: nothing of ours in it',
      );
      return { received: true };
    }
    this.logger.log(`Google Play notification ${type ?? 'voided purchase'}`);

    const purchase = await readPurchase(this.googlePlayService, purchaseToken);
    if (!purchase) {
      this.logger.warn('Google Play no longer knows the purchase notified');
      return { received: true };
    }
    const result = await this.subscriptionService.applyGoogleNotification(
      purchaseToken,
      purchase,
    );
    if (!result) {
      this.logger.log(
        'No subscription linked to this Google Play purchase yet',
      );
      return { received: true };
    }
    // The user has a subscription billed elsewhere: this purchase gave them
    // nothing, and Google refunds it if left unacknowledged
    if (result.after.provider !== BillingProvider.google) {
      return { received: true };
    }
    await acknowledgeIfNeeded(
      this.googlePlayService,
      this.logger,
      purchaseToken,
      purchase,
      this.subscriptionService.isEntitled(result.after),
    );

    const event = notification.voidedPurchaseNotification
      ? 'subscription_refunded'
      : GOOGLE_EVENTS[type ?? -1];
    if (event) {
      this.analytics?.send(
        result.after.userId,
        event,
        { ...billingEventProperties(result.after), subtype: type ?? null },
        {
          uuid: stableUuid(
            `google:${dto.message.messageId ?? `${purchaseToken}:${type}:${notification.eventTimeMillis}`}`,
          ),
          ...(event === 'subscription_canceled' ||
          event === 'subscription_refunded'
            ? { set: { plan: 'FREE' } }
            : {}),
        },
      );
    }
    return { received: true };
  }
}
