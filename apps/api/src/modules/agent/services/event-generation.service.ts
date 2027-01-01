import { Injectable } from '@nestjs/common';

import {
  AiTask,
  type GenerateEventDto,
  periodAllowsSport,
} from '@openathlete/shared';

import {
  LANGUAGE_NAMES,
  type Language,
} from 'src/common/constants/languages.constant';
import { eventGenerationAgent } from 'src/mastra/agents';
import { AiModelResolverService, AiService } from 'src/modules/ai';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  buildMetricsContext,
  buildQuestionnaireContext,
  buildTrainingProfileContext,
  buildWorkoutTargetsInstructions,
  buildZonesContext,
  convertWorkoutPaceTargetsToMs,
  createZoneIdMap,
  defaultOutputLanguageInstruction,
  fetchAthleteMetrics,
  fetchAthleteZones,
  formatZonesByType,
  getLatestMetrics,
  normalizeGoalDuration,
  questionnairePromptSection,
  repsAsPoolLengths,
  validateNoNestedRepeatBlocks,
  validateWorkoutZoneTargets,
  withRetry,
} from './event-ai-helpers';
import {
  type GeneratedTrainingSession,
  generatedTrainingSessionSchema,
} from './event-generation.schema';

@Injectable()
export class EventGenerationService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly aiModelResolver: AiModelResolverService,
    private readonly aiService: AiService,
  ) {}

  /**
   * What a prompt says about the athlete a session is written for (zones,
   * metrics, profile, questionnaires), and what checks the answer.
   */
  async athleteContext(athleteId: number, userId: number) {
    const zones = await fetchAthleteZones(this.prismaService, athleteId);
    const metrics = await fetchAthleteMetrics(this.prismaService, athleteId);
    const latestMetrics = getLatestMetrics(metrics);
    const zonesByType = formatZonesByType(zones);
    const zonesContext = buildZonesContext(zonesByType);
    const metricsContext = buildMetricsContext(latestMetrics);
    const questionnaireContext = await buildQuestionnaireContext(
      this.prismaService,
      userId,
      athleteId,
    );
    const athlete = await this.prismaService.athlete.findUnique({
      where: { athleteId },
      select: {
        user: {
          select: {
            userId: true,
            language: true,
            practicedSports: true,
            trainingGoal: true,
            weeklyTrainingHours: true,
          },
        },
      },
    });
    const profileContext = athlete
      ? buildTrainingProfileContext(athlete.user)
      : '';
    return {
      zones,
      language: athlete
        ? LANGUAGE_NAMES[athlete.user.language as Language]
        : undefined,
      isOwnAthlete: athlete?.user.userId === userId,
      zoneIdMap: createZoneIdMap(zones),
      text: `ATHLETE CONTEXT:
${zonesContext ? `TRAINING ZONES:\n${zonesContext}` : 'No training zones configured'}
${metricsContext ? `\nLATEST METRICS:\n${metricsContext}` : '\nNo metrics available'}
${profileContext ? `\nTRAINING PROFILE (told by the athlete):\n${profileContext}` : ''}${questionnairePromptSection(questionnaireContext)}`,
    };
  }

  /**
   * Checks a session the model wrote and puts it in stored units. Throws on
   * a structure the app cannot hold: callers retry with a new generation.
   */
  checkSession(
    event: GeneratedTrainingSession,
    context: Awaited<ReturnType<EventGenerationService['athleteContext']>>,
  ): GeneratedTrainingSession {
    if (event.workout) {
      validateNoNestedRepeatBlocks(event.workout);
      validateWorkoutZoneTargets(
        event.workout,
        context.zoneIdMap,
        context.zones,
      );
      convertWorkoutPaceTargetsToMs(event.workout);
      repsAsPoolLengths(event.workout, event.sport);
    }
    return {
      ...event,
      goalDuration: normalizeGoalDuration(event.goalDuration),
    };
  }

  /**
   * The sports the calendar leaves possible then, when a period limits them.
   * The kind and words of the period stay out: the choice needs neither. A
   * full time off adds nothing either, as a session was asked for anyway and
   * the form warns about it.
   */
  private async possibleSportsLine(athleteId: number, at: Date) {
    const periods = await this.prismaService.cycle.findMany({
      where: {
        athleteId,
        kind: { not: 'TRAINING' },
        startDate: { lte: at },
        endDate: { gte: at },
      },
      select: { kind: true, allowedSports: true },
    });
    const sports = (periods[0]?.allowedSports ?? []).filter((sport) =>
      periods.every((period) => periodAllowsSport(period, sport)),
    );
    return sports.length
      ? `\nPOSSIBLE SPORTS THAT DAY: ${sports.join(', ')}. Choose one of them, unless the request names another sport.\n`
      : '';
  }

  async generateTrainingEvent(
    prompt: string,
    athleteId: number,
    userId: number,
    locale?: GenerateEventDto['locale'],
    /** When the session starts, to respect the periods of the calendar */
    startDate?: Date,
  ): Promise<GeneratedTrainingSession> {
    const context = await this.athleteContext(athleteId, userId);
    const account = context.language
      ? undefined
      : await this.prismaService.user.findUnique({
          where: { userId },
          select: { language: true },
        });
    const language =
      context.language ??
      (account ? LANGUAGE_NAMES[account.language as Language] : undefined);

    const possibleSports = startDate
      ? await this.possibleSportsLine(athleteId, startDate)
      : '';

    const fullPrompt = `

Generate a training event based on this request: ${prompt}

${context.text}
${possibleSports}
CRITICAL REQUIREMENTS:
${defaultOutputLanguageInstruction(locale, language, context.isOwnAthlete)}- Return a complete training event with workout structure
- For intervals (e.g., "10x 30s/30s"), create ONE REPEAT step with repeatBlock
- Use proper step types: WARMUP, STEADY, INTERVAL_ACTIVE, INTERVAL_REST, COOLDOWN, REPEAT
- Return session content only; the server assigns startDate and endDate from the calendar day

${buildWorkoutTargetsInstructions()}`;

    // Resolved once: a missing key fails fast, before any retry
    const model = await this.aiModelResolver.resolveForUser(
      AiTask.EVENT_GENERATION,
      userId,
      { athleteId },
    );

    return withRetry(async () => {
      const event = await this.aiService.generateObject(
        eventGenerationAgent,
        model,
        fullPrompt,
        generatedTrainingSessionSchema,
      );

      // Invalid structures are retried with a new generation
      return this.checkSession(event, context);
    });
  }
}
