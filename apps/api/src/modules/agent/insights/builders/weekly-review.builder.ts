import { BadRequestException, Injectable } from '@nestjs/common';

import {
  AiInsightErrorCode,
  AiInsightKind,
  Feature,
  weeklyReviewSchema,
} from '@openathlete/shared';

import {
  addDaysToDateKey,
  startOfZonedDay,
  validTimeZone,
  zonedClock,
} from 'src/common/utils/time-zone';
import { weeklyReviewAgent } from 'src/mastra/agents';
import { AiService } from 'src/modules/ai';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { TrainingLoadService } from 'src/modules/core/services/training-load.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { withRetry } from '../../services/event-ai-helpers';
import {
  InsightBuilder,
  InsightException,
  InsightParams,
  InsightRun,
  InsightSubject,
} from '../insight-builder';
import { mondayOf, periodContext } from '../period-context';
import { fetchTrainingLog, formatTrainingLog } from '../training-log';

/** From this hour on Sunday, the week under review is the one ending */
export const REVIEW_HOUR = 18;

/**
 * The Monday of the week a review is about by default: the week ending on
 * Sunday evening, the last complete one before that.
 */
export function reviewWeek(now: Date, timeZone: string): string {
  const { date, hour } = zonedClock(now, timeZone);
  const monday = mondayOf(now, timeZone);
  const sundayEvening =
    addDaysToDateKey(monday, 6) === date && hour >= REVIEW_HOUR;
  return sundayEvening ? monday : addDaysToDateKey(monday, -7);
}

export const weekSubjectKey = (monday: string) => `week:${monday}`;

@Injectable()
export class WeeklyReviewBuilder implements InsightBuilder {
  readonly kind = AiInsightKind.WEEKLY_REVIEW;

  constructor(
    private readonly prisma: PrismaService,
    private readonly load: TrainingLoadService,
    private readonly ai: AiService,
  ) {}

  private async athleteOf(athleteId: number | undefined) {
    const athlete = athleteId
      ? await this.prisma.athlete.findUnique({
          where: { athleteId },
          include: {
            user: {
              select: { userId: true, firstName: true, timeZone: true },
            },
          },
        })
      : null;
    if (!athlete) {
      throw new BadRequestException('Only athletes have a weekly review');
    }
    return athlete;
  }

  async subject(
    user: AuthUser,
    { week }: InsightParams,
  ): Promise<InsightSubject> {
    // One's own week only: a coach reads their athletes through the digest
    const athlete = await this.athleteOf(user.athlete?.athleteId);
    const timeZone = validTimeZone(athlete.user.timeZone);
    const now = new Date();
    const monday = week ?? reviewWeek(now, timeZone);
    if (
      mondayOf(new Date(`${monday}T12:00:00Z`), 'UTC') !== monday ||
      monday > mondayOf(now, timeZone)
    ) {
      throw new BadRequestException('week must be a Monday, not in the future');
    }
    return {
      athleteId: athlete.athleteId,
      subjectKey: weekSubjectKey(monday),
      feature: Feature.AI_WEEKLY_REVIEW,
    };
  }

  async generate({ insight, user, model, language }: InsightRun) {
    const athlete = await this.athleteOf(insight.athleteId ?? undefined);
    const timeZone = validTimeZone(athlete.user.timeZone);
    const monday = insight.subjectKey.slice('week:'.length);
    const start = startOfZonedDay(monday, timeZone);
    const end = startOfZonedDay(addDaysToDateKey(monday, 7), timeZone);
    const nextEnd = startOfZonedDay(addDaysToDateKey(monday, 14), timeZone);

    const [week, next] = await Promise.all([
      periodContext(
        { prisma: this.prisma, load: this.load },
        { user, athlete, start, end },
      ),
      fetchTrainingLog(this.prisma, {
        athleteId: athlete.athleteId,
        start: end,
        end: nextEnd,
      }),
    ]);
    if (week.events.length === 0) {
      throw new InsightException(
        AiInsightErrorCode.NOTHING_TO_READ,
        'Nothing planned or recorded that week',
      );
    }
    const nextWeek = formatTrainingLog(
      next.filter((event) => event.training || event.competition),
      { timeZone, athleteUserId: athlete.user.userId },
    );
    const prompt = `Write in ${language}. The athlete's first name is ${athlete.user.firstName}.

${week.text}

PLANNED NEXT WEEK:
${nextWeek || 'Nothing planned yet.'}`;

    return withRetry(
      () =>
        this.ai.generateObject(
          weeklyReviewAgent,
          model,
          prompt,
          weeklyReviewSchema,
        ),
      2,
    );
  }
}
