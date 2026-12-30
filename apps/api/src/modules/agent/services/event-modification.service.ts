import { Injectable } from '@nestjs/common';

import {
  AiTask,
  WorkoutStepDto,
  WorkoutStepTarget,
  trainingEventSchema,
} from '@openathlete/shared';

import { eventModificationAgent } from 'src/mastra/agents';
import { AiModelResolverService, AiService } from 'src/modules/ai';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  type TrainingEventSchema,
  buildMetricsContext,
  buildQuestionnaireContext,
  buildWorkoutTargetsInstructions,
  buildZonesContext,
  convertWorkoutPaceTargetsToMinPerKm,
  convertWorkoutPaceTargetsToMs,
  createZoneIdMap,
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

@Injectable()
export class EventModificationService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly aiModelResolver: AiModelResolverService,
    private readonly aiService: AiService,
  ) {}

  async modifyTrainingEvent(
    prompt: string,
    athleteId: number,
    eventData: TrainingEventSchema,
    userId: number,
  ): Promise<TrainingEventSchema> {
    const workoutForPrompt = eventData.workout
      ? (JSON.parse(
          JSON.stringify(eventData.workout),
        ) as TrainingEventSchema['workout'])
      : null;
    convertWorkoutPaceTargetsToMinPerKm(workoutForPrompt);

    const existingEventContext = {
      name: eventData.name,
      description: eventData.description || '',
      sport: eventData.sport,
      objectives: eventData.objectives ?? [],
      type: eventData.type,
      startDate: new Date(eventData.startDate),
      endDate: new Date(eventData.endDate),
      goalDuration: eventData.goalDuration || undefined,
      goalDistance: eventData.goalDistance || undefined,
      goalElevationGain: eventData.goalElevationGain || undefined,
      goalRpe: eventData.goalRpe || undefined,
      workout: workoutForPrompt
        ? {
            steps: workoutForPrompt.steps.map((step: WorkoutStepDto) => {
              const baseStep = {
                stepType: step.stepType,
                name: step.name || undefined,
                durationType: step.durationType || undefined,
                durationValue: step.durationValue || undefined,
                notes: step.notes || undefined,
                targets: (step.targets || []).map(
                  (target: WorkoutStepTarget) => {
                    if (typeof target === 'object' && target !== null) {
                      if (target.targetType) {
                        return {
                          targetType: target.targetType,
                          targetMin: target.targetMin ?? undefined,
                          targetMax: target.targetMax ?? undefined,
                          targetValue: target.targetValue ?? undefined,
                        };
                      }
                      const entries = Object.entries(target);
                      if (entries.length > 0) {
                        return {
                          targetType: entries[0][0],
                          targetValue: entries[0][1] as number,
                        };
                      }
                    }
                    return {};
                  },
                ),
              };

              if (step.repeatBlock) {
                return {
                  ...baseStep,
                  repeatBlock: step.repeatBlock
                    ? {
                        repetitions: step.repeatBlock.repetitions,
                        childSteps: step.repeatBlock.childSteps.map(
                          (childStep: WorkoutStepDto) => ({
                            stepType: childStep.stepType,
                            name: childStep.name || undefined,
                            durationType: childStep.durationType || undefined,
                            durationValue: childStep.durationValue || undefined,
                            notes: childStep.notes || undefined,
                            targets: (childStep.targets || []).map(
                              (target: WorkoutStepTarget) => {
                                if (
                                  typeof target === 'object' &&
                                  target !== null
                                ) {
                                  if (target.targetType) {
                                    return {
                                      targetType: target.targetType,
                                      targetMin: target.targetMin ?? undefined,
                                      targetMax: target.targetMax ?? undefined,
                                      targetValue:
                                        target.targetValue ?? undefined,
                                    };
                                  }
                                  const entries = Object.entries(target);
                                  if (entries.length > 0) {
                                    return {
                                      targetType: entries[0][0],
                                      targetValue: entries[0][1] as number,
                                    };
                                  }
                                }
                                return {};
                              },
                            ),
                          }),
                        ),
                      }
                    : null,
                };
              }

              return baseStep;
            }),
          }
        : null,
    };
    // Fetch athlete's training zones and metrics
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

    const fullPrompt = `
You are modifying an existing training event. This is a COMPLETE UPDATE - you must return the FULL, COMPLETE event with ALL workout steps.

MODIFICATION REQUEST: ${prompt}

CURRENT EVENT (to be modified):
${JSON.stringify(existingEventContext, null, 2)}

ATHLETE CONTEXT:
${zonesContext ? `TRAINING ZONES:\n${zonesContext}` : 'No training zones configured'}
${metricsContext ? `\nLATEST METRICS:\n${metricsContext}` : '\nNo metrics available'}${questionnairePromptSection(questionnaireContext)}

CRITICAL REQUIREMENTS FOR THE UPDATE:
1. Return the COMPLETE, FULL training event - this is an UPDATE operation, not a partial modification
2. Include ALL workout steps in the response - do not truncate or omit any steps
3. If the modification request mentions specific changes, apply them while keeping the rest intact
4. If the modification request is general, return the complete event with all steps
5. For intervals (e.g., "10x 30s/30s"), create ONE REPEAT step with repeatBlock containing childSteps
6. Use proper step types: WARMUP, STEADY, INTERVAL_ACTIVE, INTERVAL_REST, COOLDOWN, REPEAT
7. Include ALL steps from the current workout unless explicitly asked to remove them
8. Maintain the event's startDate and endDate unless explicitly changed
9. Return the workout.steps array with ALL steps - never truncate the array

${buildWorkoutTargetsInstructions()}
- Preserve existing targets unless the modification request explicitly changes them

IMPORTANT: This is a FULL UPDATE. Return the complete event structure with all fields and all workout steps.`;

    const zoneIdMap = createZoneIdMap(zones);

    // Resolved once: a missing key fails fast, before any retry
    const model = await this.aiModelResolver.resolveForUser(
      AiTask.EVENT_MODIFICATION,
      userId,
      { athleteId },
    );

    return withRetry(async () => {
      const event = await this.aiService.generateObject(
        eventModificationAgent,
        model,
        fullPrompt,
        trainingEventSchema,
      );

      // Invalid structures are retried with a new generation
      if (event.workout) {
        validateNoNestedRepeatBlocks(event.workout);
        validateWorkoutZoneTargets(event.workout, zoneIdMap, zones);
        convertWorkoutPaceTargetsToMs(event.workout);
        repsAsPoolLengths(event.workout, event.sport);
      }

      return {
        ...event,
        goalDuration: normalizeGoalDuration(event.goalDuration),
      };
    });
  }
}
