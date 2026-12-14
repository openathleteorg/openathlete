import { z } from 'zod';

import type { TrainingObjective } from '@openathlete/database';

export type { TrainingObjective };

export const TRAINING_OBJECTIVES = [
  'RECOVERY',
  'ENDURANCE',
  'TEMPO',
  'SWEET_SPOT',
  'THRESHOLD',
  'VO2_MAX',
  'ANAEROBIC',
  'SPRINT',
  'STRENGTH',
  'MOBILITY',
  'TECHNIQUE',
  'CADENCE',
  'CLIMBING',
] as const satisfies readonly TrainingObjective[];

// Omit to preserve an existing selection. Send [] to clear it.
export const trainingObjectivesSchema = z
  .array(z.enum(TRAINING_OBJECTIVES))
  .max(TRAINING_OBJECTIVES.length)
  .refine((values) => new Set(values).size === values.length)
  .optional();
