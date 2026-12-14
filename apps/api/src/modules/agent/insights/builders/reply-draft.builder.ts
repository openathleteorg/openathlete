import { BadRequestException, Injectable } from '@nestjs/common';

import {
  AiInsightKind,
  Feature,
  activityAiSummarySchema,
  replyDraftSchema,
} from '@openathlete/shared';

import { validTimeZone } from 'src/common/utils/time-zone';
import { replyDraftAgent } from 'src/mastra/agents';
import { AiService } from 'src/modules/ai';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { withRetry } from '../../services/event-ai-helpers';
import { coachNotesBlock, coachToneBlock } from '../coach-context';
import {
  InsightBuilder,
  InsightParams,
  InsightRun,
  InsightSubject,
  coachedAthlete,
  readableEvent,
} from '../insight-builder';
import { fetchTrainingLog, formatTrainingLog } from '../training-log';

const DAY_MS = 24 * 3600 * 1000;

@Injectable()
export class ReplyDraftBuilder implements InsightBuilder {
  readonly kind = AiInsightKind.REPLY_DRAFT;

  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly ai: AiService,
  ) {}

  /** The activity and its athlete, for a coach of that athlete only */
  private async activityOf(user: AuthUser, eventId: number | undefined) {
    const event = await readableEvent(
      this.prisma,
      this.abilities,
      user,
      eventId,
      {
        activity: {
          select: {
            aiSummary: true,
            messageThread: {
              select: {
                messages: {
                  orderBy: { createdAt: 'desc' as const },
                  take: 1,
                  select: { createdAt: true },
                },
              },
            },
          },
        },
      },
    );
    if (!event.activity) {
      throw new BadRequestException('Replies are drafted on activities');
    }
    const athlete = await coachedAthlete(
      this.prisma,
      this.abilities,
      user,
      event.athleteId,
    );
    return { event, activity: event.activity, athlete };
  }

  async subject(
    user: AuthUser,
    { eventId }: InsightParams,
  ): Promise<InsightSubject> {
    const { event, activity, athlete } = await this.activityOf(user, eventId);
    // A new comment or answer makes the kept draft an answer to the past
    const lastMessage = activity.messageThread?.messages[0]?.createdAt;
    return {
      athleteId: athlete.athleteId,
      subjectKey: `event:${event.eventId}`,
      feature: Feature.AI_REPLY_DRAFT,
      coachOf: athlete.athleteId,
      athleteConsent: true,
      changedAt: new Date(
        Math.max(event.updatedAt.getTime(), lastMessage?.getTime() ?? 0),
      ),
    };
  }

  async generate({ insight, user, model, language }: InsightRun) {
    const eventId = Number(insight.subjectKey.slice('event:'.length));
    const { event, activity, athlete } = await this.activityOf(user, eventId);
    const timeZone = validTimeZone(athlete.user.timeZone);
    const { athleteId } = athlete;
    const log = { timeZone, athleteUserId: athlete.user.userId };

    const [session, coming, notes, tone] = await Promise.all([
      fetchTrainingLog(this.prisma, {
        athleteId,
        start: event.startDate,
        end: new Date(event.startDate.getTime() + 1),
      }),
      fetchTrainingLog(this.prisma, {
        athleteId,
        start: new Date(),
        end: new Date(Date.now() + 4 * DAY_MS),
      }),
      coachNotesBlock(this.prisma, user.userId, athleteId),
      coachToneBlock(this.prisma, user.userId),
    ]);
    const summary = activityAiSummarySchema.safeParse(activity.aiSummary);

    const prompt = `Default language: ${language}. The athlete's first name is ${athlete.user.firstName}.

THE SESSION AND WHAT WAS SAID ABOUT IT:
${formatTrainingLog(
  session.filter((item) => item.eventId === event.eventId),
  log,
)}
${summary.success ? `Analysis of the activity:\n${[summary.data.headline, ...summary.data.points].map((line) => `- ${line}`).join('\n')}` : ''}

PLANNED IN THE NEXT DAYS:
${formatTrainingLog(coming, log) || 'Nothing planned.'}

THE COACH'S PRIVATE NOTES ABOUT THE ATHLETE:
${notes}

EARLIER MESSAGES BY THE COACH (their tone, to match):
${tone || 'None yet.'}`;

    return withRetry(
      () =>
        this.ai.generateObject(
          replyDraftAgent,
          model,
          prompt,
          replyDraftSchema,
        ),
      2,
    );
  }
}
