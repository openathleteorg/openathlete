import { Job } from 'bullmq';

import { Processor, WorkerHost } from '@nestjs/bullmq';

import { AiInsightKind } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';
import { weeklyReviewNotification } from 'src/modules/notification/push/weekly-review';
import { PushNotificationService } from 'src/modules/notification/services/push-notification.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  AI_INSIGHT_QUEUE,
  AUTO_INPUT,
  AiInsightJob,
  AiInsightService,
} from './ai-insight.service';

/**
 * Writes the insights. A job never fails: the service saves the failure on
 * the insight, where the app shows it.
 */
@Processor(AI_INSIGHT_QUEUE, { concurrency: 4 })
export class AiInsightProcessor extends WorkerHost {
  constructor(
    private readonly insights: AiInsightService,
    private readonly prisma: PrismaService,
    private readonly push: PushNotificationService,
  ) {
    super();
  }

  async process(job: Job<AiInsightJob>) {
    const written = await this.insights.run(job.data);
    // Only the review nobody asked for is announced: the others are awaited
    if (
      written?.kind === AiInsightKind.WEEKLY_REVIEW &&
      (written.input as typeof AUTO_INPUT | null)?.auto
    ) {
      const [user, saved] = await Promise.all([
        this.prisma.user.findUnique({
          where: { userId: written.userId },
          select: { language: true },
        }),
        this.prisma.aiInsight.findUnique({
          where: { aiInsightId: written.aiInsightId },
          select: { result: true },
        }),
      ]);
      const headline = (saved?.result as { headline?: string } | null)
        ?.headline;
      if (user && headline) {
        const { title, body } = weeklyReviewNotification(
          user.language as Language,
          headline,
        );
        await this.push.sendPushNotification({
          userId: written.userId,
          title,
          body,
          data: {
            type: 'weekly_review',
            week: written.subjectKey.slice('week:'.length),
          },
        });
      }
    }
    return { written: Boolean(written) };
  }
}
