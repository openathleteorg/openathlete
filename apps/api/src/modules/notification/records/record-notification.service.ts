import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { LifecycleEmailKind, Prisma } from '@openathlete/database';
import {
  ApiEnvSchemaType,
  type EmailLanguage,
  YEAR_REVIEW_RECORD_SPORTS,
} from '@openathlete/shared';

import { isDemoEmail } from 'src/common/utils/demo-athlete';
import { maskEmail } from 'src/common/utils/mask-email';
import {
  AnalyticsService,
  stableUuid,
} from 'src/modules/analytics/analytics.service';
import {
  PeriodBest,
  beatsPrevious,
  periodBests,
} from 'src/modules/core/services/record.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { buildRecordEmail } from '../emails/templates/lifecycle/record.template';
import { WeeklyRecord } from '../emails/templates/lifecycle/weekly-recap.template';
import { campaignLink } from '../lifecycle/campaign-link';
import {
  ListEmailConfig,
  listFooter,
  signedSenderName,
  unsubscribeHeaders,
} from '../lifecycle/list-email';
import { EmailTransportService } from '../services/email-transport.service';
import { orderRecords } from '../weekly/weekly-window';

const HOUR = 3_600_000;
const KIND = LifecycleEmailKind.RECORD;
/** A session older than this is history coming in, not news */
const MAX_ACTIVITY_AGE = 7 * 24 * HOUR;
/** A new account is still receiving its history */
const MIN_ACCOUNT_AGE = 48 * HOUR;
const WEEK = 7 * 24 * HOUR;
/** Efforts over the same length before this one, for a record to mean something */
export const MIN_EARLIER_EFFORTS = 5;

/** A record of an activity, and whose it is */
export interface RecordNews {
  athleteId: number;
  eventId: number;
  record: Omit<WeeklyRecord, 'url'>;
}

/**
 * Lengths long enough to be a record worth a message: a 400 m split or a
 * 5 s sprint falls every other week
 */
export function isWorthTelling(
  best: Pick<PeriodBest, 'family' | 'distance' | 'duration'>,
): boolean {
  if (best.family === 'RIDE') return (best.duration ?? 0) >= 60;
  return (best.distance ?? 0) >= (best.family === 'SWIM' ? 400 : 1000);
}

/** The Monday of the week of `now`, in UTC: one record email a week */
export function recordWeek(now: Date): string {
  const monday = new Date(now);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  return monday.toISOString().slice(0, 10);
}

/**
 * Tells an athlete that a session just beat one of their records: the text
 * of the push that follows an activity, and an email to those who do not
 * open the app. Off for the email unless the instance sends email and
 * EMAIL_SIGNATURE names who writes.
 */
@Injectable()
export class RecordNotificationService {
  private readonly logger = new Logger(RecordNotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly transport: EmailTransportService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  /**
   * The record a recent activity set, when it is worth telling: the longest
   * effort that beats what stood before, over a length the athlete has done
   * often enough. One per activity; null otherwise.
   */
  async newsOf(
    eventActivityId: number,
    now = new Date(),
  ): Promise<RecordNews | null> {
    const activity = await this.prisma.eventActivity.findUnique({
      where: { eventActivityId },
      select: {
        eventId: true,
        event: { select: { athleteId: true, startDate: true } },
      },
    });
    const athleteId = activity?.event.athleteId;
    if (!activity || !athleteId) return null;
    const { startDate } = activity.event;
    if (now.getTime() - startDate.getTime() > MAX_ACTIVITY_AGE) return null;

    // Bests since the activity: one a later session already beat is no news
    const bests = await periodBests(this.prisma, athleteId, startDate, now);
    const candidates = orderRecords(
      bests.filter(
        (best) =>
          best.eventId === activity.eventId &&
          beatsPrevious(best) &&
          isWorthTelling(best),
      ),
    );
    for (const best of candidates) {
      const earlier = await this.prisma.record.count({
        where: {
          athleteId,
          type: best.type,
          distance: best.distance,
          duration: best.duration,
          date: { lt: startDate },
          eventActivity: {
            sport: { in: [...YEAR_REVIEW_RECORD_SPORTS[best.family]] },
          },
        },
      });
      if (earlier >= MIN_EARLIER_EFFORTS) {
        return {
          athleteId,
          eventId: activity.eventId,
          record: {
            family: best.family,
            type: best.type,
            distance: best.distance,
            duration: best.duration,
            value: best.value,
            previous: best.previous as number,
          },
        };
      }
    }
    return null;
  }

  /**
   * Emails the record to the athlete, once a week at most. Never throws:
   * it follows an import, which it must not fail.
   * @returns whether this call sent it
   */
  async sendEmail(news: RecordNews, now = new Date()): Promise<boolean> {
    return this.email(news, now).catch((error: unknown) => {
      this.logger.error(
        `Could not email a record of athlete ${news.athleteId}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    });
  }

  private async email(news: RecordNews, now: Date): Promise<boolean> {
    const signature = this.config.get('EMAIL_SIGNATURE');
    if (!signature || !this.transport.isEnabled()) return false;

    const user = await this.prisma.user.findFirst({
      where: { athlete: { athleteId: news.athleteId } },
      select: {
        userId: true,
        email: true,
        firstName: true,
        language: true,
        emailRecap: true,
        createdAt: true,
      },
    });
    if (
      !user ||
      !user.emailRecap ||
      isDemoEmail(user.email) ||
      now.getTime() - user.createdAt.getTime() < MIN_ACCOUNT_AGE
    ) {
      return false;
    }

    // The week of the claim turns on Monday, and a session a provider
    // sends again is still the record: seven days between two emails
    const recent = await this.prisma.lifecycleEmail.findFirst({
      where: {
        userId: user.userId,
        kind: KIND,
        sentAt: { gt: new Date(now.getTime() - WEEK) },
      },
      select: { lifecycleEmailId: true },
    });
    if (recent) return false;

    const claim = await this.prisma.lifecycleEmail
      .create({
        data: {
          userId: user.userId,
          kind: KIND,
          ref: recordWeek(now),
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
      const language = user.language as EmailLanguage;
      const config = this.listConfig();
      const link = (path: string) =>
        campaignLink(`${config.appUrl}${path}`, KIND);
      const email = buildRecordEmail({
        language,
        name: user.firstName || undefined,
        signature,
        footer: listFooter(config, user.userId, 'recap', language),
        record: {
          ...news.record,
          url: link(`/dashboard/activity/${news.eventId}`),
        },
        recordsUrl: link('/dashboard/records'),
      });
      await this.transport.send({
        to: user.email,
        subject: email.subject,
        html: email.html,
        text: email.text,
        kind: 'record',
        idempotencyKey: `openathlete-lifecycle-${claim.lifecycleEmailId}`,
        senderName: signedSenderName(
          signature,
          this.config.get('EMAIL_FROM_NAME'),
        ),
        headers: unsubscribeHeaders(config, user.userId, 'recap'),
      });
      await this.reportSent(user.userId, news, 'email', {
        uuid: stableUuid(`lifecycle_email:${claim.lifecycleEmailId}`),
      });
      return true;
    } catch (error) {
      // Given back: the next record of the week may be told
      await this.prisma.lifecycleEmail
        .delete({ where: { lifecycleEmailId: claim.lifecycleEmailId } })
        .catch(() => undefined);
      this.logger.error(
        `Could not send the record email to ${maskEmail(user.email)}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /** For the return within three days, by channel and kind of record */
  async reportSent(
    userId: number,
    { record }: RecordNews,
    channel: 'email' | 'push',
    options: { uuid?: string } = {},
  ): Promise<void> {
    await this.analytics?.capture(
      userId,
      'record_notification_sent',
      {
        channel,
        family: record.family,
        record_type: record.type,
        distance: record.distance,
        duration: record.duration,
      },
      options,
    );
  }

  private listConfig(): ListEmailConfig {
    const appUrl = this.config.get('APP_URL').replace(/\/$/, '');
    return {
      secret: this.config.get('JWT_SECRET_KEY'),
      appUrl,
      apiUrl: (this.config.get('API_PUBLIC_URL') ?? `${appUrl}/api`).replace(
        /\/$/,
        '',
      ),
    };
  }
}
