import { Injectable } from '@nestjs/common';

import {
  AiInsightErrorCode,
  AiInsightKind,
  Feature,
  noteSuggestionsSchema,
} from '@openathlete/shared';

import { noteSuggestionsAgent } from 'src/mastra/agents';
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

/** What is worth a note shows over weeks, not days */
const PERIOD_MS = 28 * 24 * 3600 * 1000;

@Injectable()
export class NoteSuggestionsBuilder implements InsightBuilder {
  readonly kind = AiInsightKind.NOTE_SUGGESTIONS;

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
      feature: Feature.AI_NOTE_SUGGESTIONS,
      coachOf: athlete.athleteId,
      athleteConsent: true,
    };
  }

  async generate({ insight, user, model, language }: InsightRun) {
    const athlete = await coachedAthlete(
      this.prisma,
      this.abilities,
      user,
      insight.athleteId ?? undefined,
    );
    const now = new Date();
    const since = new Date(now.getTime() - PERIOD_MS);
    const [period, notes, conversation] = await Promise.all([
      periodContext(
        { prisma: this.prisma, load: this.load },
        { user, athlete, start: since, end: now, now },
      ),
      coachNotesBlock(this.prisma, user.userId, athlete.athleteId),
      conversationBlock(this.prisma, user.userId, athlete.user.userId, since),
    ]);
    if (period.events.length === 0 && !conversation) {
      throw new InsightException(
        AiInsightErrorCode.NOTHING_TO_READ,
        'Nothing recorded or said over the last four weeks',
      );
    }
    const prompt = `Write in ${language}. The athlete's first name is ${athlete.user.firstName}.

${period.text}

PRIVATE MESSAGES BETWEEN THE COACH AND THE ATHLETE:
${conversation || 'None over the period.'}

THE NOTES THE COACH ALREADY HAS (never suggest what they say):
${notes}`;

    return withRetry(
      () =>
        this.ai.generateObject(
          noteSuggestionsAgent,
          model,
          prompt,
          noteSuggestionsSchema,
        ),
      2,
    );
  }
}
