import { z } from 'zod';

// ============================================================================
// Import Training Plan DTOs
// ============================================================================
// DTOs for importing a temporary training plan into a user's account.
// ============================================================================

// The athletes a coach imports the plan for; without it, the user's own calendar
const importPlanAthleteIdsSchema = z
  .array(z.number().int().positive())
  .min(1)
  .max(100)
  .optional();

// DTO for the request body (token is in URL)
export const importPlanBodyDtoSchema = z.object({
  startDate: z.coerce.date(),
  athleteIds: importPlanAthleteIdsSchema,
});

export type ImportPlanBodyDto = z.infer<typeof importPlanBodyDtoSchema>;

// DTO for the full import request (used by frontend)
export const importPlanDtoSchema = z.object({
  planToken: z.string().uuid(),
  startDate: z.coerce.date(),
  athleteIds: importPlanAthleteIdsSchema,
});

export type ImportPlanResultDto = {
  name: string;
  /** One plan per calendar it went into */
  trainingPlanIds: number[];
};

export type ImportPlanDto = z.infer<typeof importPlanDtoSchema>;

export const createTemporaryPlanDtoSchema = z.object({
  planData: z.unknown(), // Will be validated as SEOPlanData
});

export type CreateTemporaryPlanDto = z.infer<
  typeof createTemporaryPlanDtoSchema
>;
