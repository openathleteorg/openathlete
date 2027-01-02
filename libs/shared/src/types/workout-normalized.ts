import { z } from 'zod';

import { swimStepFields, zoneReferenceSchema } from './dtos/core/workout.dto';
import {
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from './misc';
import { SPORT_TYPE } from './misc/core/sport-type.enum';

// Normalized structure for provider exports (repeat blocks are flattened)

export const normalizedWorkoutStepTargetSchema = z.object({
  targetType: z.nativeEnum(WORKOUT_TARGET_TYPE),
  targetMin: z.number().nullable().optional(),
  targetMax: z.number().nullable().optional(),
  targetValue: z.number().nullable().optional(),
  metricType: z.string().nullable().optional(),
  /** Finds the zone by name when its id no longer exists; never sent */
  zoneReference: zoneReferenceSchema.nullable().optional(),
});

export type NormalizedWorkoutStepTarget = z.infer<
  typeof normalizedWorkoutStepTargetSchema
>;

export const normalizedWorkoutStepSchema = z.object({
  orderIndex: z.number(),
  stepType: z.nativeEnum(WORKOUT_STEP_TYPE),
  name: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  durationType: z.nativeEnum(WORKOUT_DURATION_TYPE),
  durationValue: z.number().nullable().optional(),
  durationTarget: z.number().nullable().optional(),
  ...swimStepFields,
  targets: z.array(normalizedWorkoutStepTargetSchema).default([]),
});

export type NormalizedWorkoutStep = z.infer<typeof normalizedWorkoutStepSchema>;

export const normalizedWorkoutSchema = z.object({
  sport: z.nativeEnum(SPORT_TYPE),
  title: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  steps: z.array(normalizedWorkoutStepSchema).default([]),
});

export type NormalizedWorkout = z.infer<typeof normalizedWorkoutSchema>;
