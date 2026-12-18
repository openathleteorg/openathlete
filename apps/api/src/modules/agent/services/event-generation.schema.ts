import type { z } from 'zod';

import { trainingEventSchema } from '@openathlete/shared';

/** The controller assigns calendar dates from the requested day and time zone. */
export const generatedTrainingSessionSchema = trainingEventSchema.omit({
  startDate: true,
  endDate: true,
});

export type GeneratedTrainingSession = z.infer<
  typeof generatedTrainingSessionSchema
>;
