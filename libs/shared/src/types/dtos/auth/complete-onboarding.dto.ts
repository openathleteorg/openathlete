import { z } from 'zod';

import {
  coachCurrentToolSchema,
  coachTeamSizeSchema,
  practicedSportsSchema,
  targetRaceSchema,
  trainingGoalSchema,
  weeklyTrainingHoursSchema,
} from './training-profile.dto';

export const ACQUISITION_SOURCES = [
  'REDDIT',
  'GOOGLE',
  'AI_ASSISTANT',
  'COACH_OR_FRIEND',
  'DISCORD',
  'YOUTUBE',
  'INSTAGRAM',
  'OTHER',
] as const;

export const acquisitionSourceSchema = z.enum(ACQUISITION_SOURCES);

export type AcquisitionSource = z.infer<typeof acquisitionSourceSchema>;

export const ONBOARDING_PLATFORMS = [
  'WEB',
  'MOBILE_WEB',
  'IOS',
  'ANDROID',
] as const;
export type OnboardingPlatform = (typeof ONBOARDING_PLATFORMS)[number];

export const completeOnboardingDtoSchema = z.object({
  roles: z.array(z.enum(['ATHLETE', 'COACH'])).min(1),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  weight: z.number().positive().optional(),
  height: z.number().positive().optional(),
  hrMax: z.number().int().positive().optional(),
  hrRest: z.number().int().positive().optional(),
  coachEmail: z.string().email().optional(),
  athleteEmails: z.array(z.string().email()).optional(),
  acquisitionSource: acquisitionSourceSchema.optional(),
  // Asked since the second onboarding; older apps still send the fields above
  practicedSports: practicedSportsSchema.optional(),
  trainingGoal: trainingGoalSchema.optional(),
  weeklyTrainingHours: weeklyTrainingHoursSchema.optional(),
  coachTeamSize: coachTeamSizeSchema.optional(),
  coachCurrentTool: coachCurrentToolSchema.optional(),
  targetRace: targetRaceSchema.optional(),
  /** Where it was completed: the coach's first emails suggest a computer */
  platform: z.enum(ONBOARDING_PLATFORMS).optional(),
});

export type CompleteOnboardingDto = z.infer<typeof completeOnboardingDtoSchema>;
