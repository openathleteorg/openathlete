import { z } from 'zod';

import { ONBOARDING_SPORTS } from '../auth/training-profile.dto';

/** Languages a coach may speak: those of the app */
export const COACH_SEARCH_LANGUAGES = [
  'en',
  'fr',
  'it',
  'es',
  'pt',
  'de',
  'pl',
  'nl',
] as const;
export const COACH_SEARCH_FORMATS = ['REMOTE', 'IN_PERSON', 'EITHER'] as const;
/** Monthly budget, in euros for everyone: an order of magnitude, not a price */
export const COACH_SEARCH_BUDGETS = [
  'UNDER_50',
  'FROM_50_TO_100',
  'FROM_100_TO_200',
  'OVER_200',
  'UNKNOWN',
] as const;
export const COACH_SEARCH_GOAL_MAX = 300;
export const COACH_SEARCH_CITY_MAX = 80;

export const coachSearchRequestDtoSchema = z.object({
  sport: z.enum(ONBOARDING_SPORTS),
  goal: z.string().trim().min(3).max(COACH_SEARCH_GOAL_MAX),
  language: z.enum(COACH_SEARCH_LANGUAGES),
  format: z.enum(COACH_SEARCH_FORMATS),
  city: z
    .string()
    .trim()
    .max(COACH_SEARCH_CITY_MAX)
    .transform((city) => city || null)
    .nullable()
    .optional(),
  budget: z.enum(COACH_SEARCH_BUDGETS),
});

export type CoachSearchRequestDto = z.infer<typeof coachSearchRequestDtoSchema>;

/** The athlete's request, as last sent; resending it replaces it */
export type CoachSearchRequest = Omit<CoachSearchRequestDto, 'city'> & {
  city: string | null;
  updatedAt: Date;
};
