import { Injectable } from '@nestjs/common';

import { AiInsight } from '@openathlete/database';
import {
  AiInsightErrorCode,
  AiInsightKind,
  Feature,
  athleteDigestResultSchema,
  athleteDigestSchema,
} from '@openathlete/shared';

import { validTimeZone } from 'src/common/utils/time-zone';
import { athleteDigestAgent } from 'src/mastra/agents';
import { AiService } from 'src/modules/ai';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { TrainingLoadService } from 'src/modules/core/services/training-load.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { withRetry } from '../../services/event-ai-helpers';
import { coachNotesBlock, conversationBlock } from '../coach-context';
import {
  InsightBuilder,
  InsightException,
  InsightParams,
  InsightRun,
  InsightSubject,
  coachedAthlete,
} from '../insight-builder';
import { periodContext } from '../period-context';
import { fetchTrainingLog, formatTrainingLog } from '../training-log';

const DAY_MS = 24 * 3600 * 1000;
/** A first digest covers two weeks */
const FIRST_DAYS = 14;
/** Asked twice in a row, a digest still covers a week: never an empty one */
const MIN_DAYS = 7;
const MAX_DAYS = 28;

/**
 * Where a digest starts: where the previous one stopped, within a week to
 * four weeks back.
 */
export function digestSince(previous: AiInsight | null, now: Date): Date {
  const before = athleteDigestResultSchema.safeParse(previous?.result);
  const from = before.success
    ? Date.parse(before.data.until)
    : now.getTime() - FIRST_DAYS * DAY_MS;
  return new Date(
    Math.max(
      Math.min(from, now.getTime() - MIN_DAYS * DAY_MS),
      now.getTime() - MAX_DAYS * DAY_MS,
    ),
  );
}

@Injectable()
export class AthleteDigestBuilder implements InsightBuilder {
  readonly kind = AiInsightKind.ATHLETE_DIGEST;

  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly load: TrainingLoadService,
    private readonly ai: AiService,
  ) {}

  async subject(
    user: AuthUser,
    { athleteId }: InsightParams,
  ): Promise<InsightSubject> {
    const athlete = await coachedAthlete(
      this.prisma,
      this.abilities,
      user,
      athleteId,
    );
    return {
      athleteId: athlete.athleteId,
      subjectKey: `athlete:${athlete.athleteId}`,
      feature: Feature.AI_ATHLETE_DIGEST,
      coachOf: athlete.athleteId,
      athleteConsent: true,
    };
  }

  input(_dto: unknown, previous: AiInsight | null) {
    return { since: digestSince(previous, new Date()).toISOString() };
  }

  async generate({ insight, user, model, language }: InsightRun) {
    const athlete = await coachedAthlete(
      this.prisma,
      this.abilities,
      user,
      insight.athleteId ?? undefined,
    );
    const now = new Date();
    const since = new Date((insight.input as { since: string }).since);
    const timeZone = validTimeZone(athlete.user.timeZone);

    const [period, coming, notes, conversation] = await Promise.all([
      periodContext(
        { prisma: this.prisma, load: this.load },
        { user, athlete, start: since, end: now, now },
      ),
      fetchTrainingLog(this.prisma, {
        athleteId: athlete.athleteId,
        start: now,
        end: new Date(now.getTime() + 7 * DAY_MS),
      }),
      coachNotesBlock(this.prisma, user.userId, athlete.athleteId),
      conversationBlock(this.prisma, user.userId, athlete.user.userId, since),
    ]);
    if (period.events.length === 0 && !conversation) {
      throw new InsightException(
        AiInsightErrorCode.NOTHING_TO_READ,
        'Nothing planned, recorded or said over the period',
      );
    }
    const prompt = `Write in ${language}. The athlete's first name is ${athlete.user.firstName}.

${period.text}

PRIVATE MESSAGES BETWEEN THE COACH AND THE ATHLETE:
${conversation || 'None over the period.'}

PLANNED IN THE NEXT 7 DAYS:
${formatTrainingLog(coming, { timeZone, athleteUserId: athlete.user.userId, now }) || 'Nothing planned.'}

THE COACH'S PRIVATE NOTES ABOUT THE ATHLETE:
${notes}`;

    const digest = await withRetry(
      () =>
        this.ai.generateObject(
          athleteDigestAgent,
          model,
          prompt,
          athleteDigestSchema,
        ),
      2,
    );
    return { ...digest, since: since.toISOString(), until: now.toISOString() };
  }
}
