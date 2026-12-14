import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { AI_INSIGHT_TASKS, AiInsightKind, Feature } from '@openathlete/shared';

import {
  addDaysToDateKey,
  startOfZonedDay,
  validTimeZone,
  zonedClock,
} from 'src/common/utils/time-zone';
import { AiModelResolverService } from 'src/modules/ai';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { AiInsightService } from './ai-insight.service';
import { REVIEW_HOUR, weekSubjectKey } from './builders/weekly-review.builder';
import { mondayOf } from './period-context';

/** A late run (after a restart) still writes until 22:59, never at night */
const LAST_REVIEW_HOUR = 22;

/**
 * Writes, on Sunday evening at the athlete's local time, the review of the
 * week that ends, for the athletes who allowed AI, can run it and trained
 * or had something planned.
 */
@Injectable()
export class WeeklyReviewScheduler {
  private readonly logger = new Logger(WeeklyReviewScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeatureAccessService,
    private readonly aiModelResolver: AiModelResolverService,
    private readonly insights: AiInsightService,
  ) {}

  @Cron('*/15 * * * *')
  async startWeeklyReviews(now = new Date()): Promise<number> {
    const users = await this.prisma.user.findMany({
      where: {
        aiDataSharingConsentAt: { not: null },
        demoOwnerId: null,
        athlete: { isNot: null },
      },
      select: {
        userId: true,
        timeZone: true,
        athlete: { select: { athleteId: true } },
      },
    });

    let started = 0;
    for (const user of users) {
      try {
        const timeZone = validTimeZone(user.timeZone);
        const { date, hour } = zonedClock(now, timeZone);
        const monday = mondayOf(now, timeZone);
        if (
          addDaysToDateKey(monday, 6) !== date ||
          hour < REVIEW_HOUR ||
          hour > LAST_REVIEW_HOUR
        ) {
          continue;
        }
        const athleteId = user.athlete!.athleteId;
        const subjectKey = weekSubjectKey(monday);
        const kind = AiInsightKind.WEEKLY_REVIEW;
        // Asked for by hand or started by an earlier run
        const existing = await this.prisma.aiInsight.findUnique({
          where: {
            userId_kind_subjectKey: { userId: user.userId, kind, subjectKey },
          },
          select: { aiInsightId: true },
        });
        if (existing) continue;
        const events = await this.prisma.event.count({
          where: {
            athleteId,
            startDate: {
              gte: startOfZonedDay(monday, timeZone),
              lt: startOfZonedDay(addDaysToDateKey(monday, 7), timeZone),
            },
          },
        });
        if (events === 0) continue;
        if (!(await this.features.can(user.userId, Feature.AI_WEEKLY_REVIEW))) {
          continue;
        }
        // No row for those without a model: nothing to show them
        const model = await this.aiModelResolver.tryResolveForAthlete(
          AI_INSIGHT_TASKS[kind],
          athleteId,
        );
        if (!model) continue;
        if (
          await this.insights.startAuto(
            kind,
            user.userId,
            athleteId,
            subjectKey,
          )
        ) {
          started++;
        }
      } catch (error) {
        this.logger.error(
          `Weekly review of user ${user.userId} not started`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    if (started > 0) this.logger.log(`Started ${started} weekly reviews`);
    return started;
  }
}
