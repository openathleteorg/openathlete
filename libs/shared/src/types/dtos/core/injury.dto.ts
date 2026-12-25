import { z } from 'zod';

import { INJURY_STATUS } from '../../misc';

export const athleteInjurySchema = z.object({
  athleteInjuryId: z.number(),
  athleteId: z.number(),
  location: z.string(),
  painScore: z.number().min(0).max(1),
  context: z.string(),
  status: z.nativeEnum(INJURY_STATUS),
  sourceActivityId: z.number().nullable(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type AthleteInjury = z.infer<typeof athleteInjurySchema>;

/**
 * An injury recorded by hand, in the app or by an agent. Pain is given out of
 * 10, as the athlete says it, and stored 0-1 like the rows the activity
 * feedback extracts: `athleteInjurySchema` keeps the stored scale.
 */
export const createInjuryDtoSchema = z.object({
  location: z.string().trim().min(1).max(100),
  painOutOf10: z.number().int().min(0).max(10),
  status: z.nativeEnum(INJURY_STATUS).default(INJURY_STATUS.STABLE),
  context: z.string().max(2000).default(''),
});

export const updateInjuryDtoSchema = z.object({
  location: z.string().trim().min(1).max(100).optional(),
  painOutOf10: z.number().int().min(0).max(10).optional(),
  status: z.nativeEnum(INJURY_STATUS).optional(),
  context: z.string().max(2000).optional(),
});

export type CreateInjuryDto = z.infer<typeof createInjuryDtoSchema>;
export type UpdateInjuryDto = z.infer<typeof updateInjuryDtoSchema>;
