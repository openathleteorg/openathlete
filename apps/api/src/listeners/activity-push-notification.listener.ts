import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';

import { AiTask, type EmailLanguage } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';
import { ActivityImportedEvent } from 'src/events';
import { AiModelResolverService } from 'src/modules/ai';
import { recordPush } from 'src/modules/notification/emails/templates/lifecycle/record.template';
import { getPushNotificationTranslation } from 'src/modules/notification/push';
import { RecordNotificationService } from 'src/modules/notification/records/record-notification.service';
import { PushNotificationService } from 'src/modules/notification/services/push-notification.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

@Injectable()
export class ActivityPushNotificationListener {
  private readonly logger = new Logger(ActivityPushNotificationListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushNotificationService: PushNotificationService,
    private readonly aiModelResolver: AiModelResolverService,
    private readonly records: RecordNotificationService,
  ) {}

  @OnEvent(ActivityImportedEvent.SLUG, { async: true })
  async handleActivityImported(event: ActivityImportedEvent) {
    const { eventActivityId, eventId, bulkImport } = event.payload;

    if (bulkImport) {
      return;
    }

    try {
      await new Promise((resolve) => setTimeout(resolve, 2000));

      const activity = await this.prisma.eventActivity.findUnique({
        where: { eventActivityId: eventActivityId },
        include: {
          event: {
            include: {
              athlete: {
                include: {
                  user: {
                    select: {
                      userId: true,
                      language: true,
                      pushToken: true,
                    },
                  },
                },
              },
            },
          },
          feedbackQuestions: {
            select: {
              activityFeedbackQuestionId: true,
            },
          },
        },
      });

      if (
        !activity ||
        !activity.event?.athleteId ||
        !activity.event.athlete?.user
      ) {
        this.logger.debug(
          `Activity ${eventActivityId} not found or has no user, skipping push notification`,
        );
        return;
      }

      const user = activity.event.athlete.user;
      const athleteId = activity.event.athleteId;

      // A record the session set: an email to those who do not open the
      // app, and the words of the one push, never a second one
      // Neither may cost the push: a failed look is no record, and the
      // email goes on its own, never throwing
      const news = await this.records.newsOf(eventActivityId).catch(() => null);
      if (news) void this.records.sendEmail(news);

      if (!user.pushToken) {
        this.logger.debug(
          `User ${user.userId} does not have a push token, skipping notification`,
        );
        return;
      }

      const hasAIAccess =
        (await this.aiModelResolver.tryResolveForAthlete(
          AiTask.POST_ACTIVITY_QUESTIONS,
          athleteId,
        )) !== null;

      const athleteSettings = await this.prisma.athleteSettings.findUnique({
        where: { athleteId: athleteId },
      });

      const feedbackQuestionsEnabled =
        hasAIAccess && athleteSettings?.requireFeedbackQuestions !== false;

      const hasQuestions = activity.feedbackQuestions.length > 0;

      const language = (user.language ?? Language.FR) as Language;
      const translation = news
        ? recordPush(language as EmailLanguage, {
            ...news.record,
            url: null,
          })
        : getPushNotificationTranslation('activity_processed', language, {
            hasQuestions: feedbackQuestionsEnabled && hasQuestions,
          });

      await this.pushNotificationService.sendPushNotification({
        userId: user.userId,
        title: translation.title,
        body: translation.body,
        data: {
          type: 'activity_processed',
          eventId: String(eventId),
          eventActivityId: String(eventActivityId),
          hasQuestions: String(hasQuestions),
        },
      });

      if (news) await this.records.reportSent(user.userId, news, 'push');

      this.logger.log(
        `Push notification sent for activity ${eventActivityId} to user ${user.userId}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to send push notification for activity ${eventActivityId}:`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }
}
