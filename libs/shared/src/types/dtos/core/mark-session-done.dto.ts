import { z } from 'zod';

/**
 * A planned session done without a recording, as the athlete reports it.
 * Everything is optional: one tap marks it done.
 */
export const markSessionDoneDtoSchema = z.object({
  /** Seconds, at most a day */
  duration: z.number().int().positive().max(86_400).nullish(),
  /** 0.0-1.0, as RPE is stored */
  rpe: z.number().min(0).max(1).nullish(),
  note: z.string().trim().max(2000).nullish(),
});

export type MarkSessionDoneDto = z.infer<typeof markSessionDoneDtoSchema>;
