import { z } from 'zod';

import { emailLanguageSchema } from '../../../email/email';
import { SPORT_TYPE } from '../../misc/core/sport-type.enum';

/**
 * Sports a connection leaves out of its activity import. A deny-list, so a
 * sport type added later keeps coming in. Duplicates are dropped.
 */
export const excludedSportsSchema = z
  .array(z.nativeEnum(SPORT_TYPE))
  .max(Object.keys(SPORT_TYPE).length)
  .transform((sports) => [...new Set(sports)]);

/** Whether a connection's sport filter leaves an imported activity out */
export function isSportExcluded(
  excludedSports: readonly string[] | null | undefined,
  sport: string | null | undefined,
): boolean {
  if (!sport || !excludedSports?.length) return false;
  return excludedSports.includes(sport);
}

export const providerPreferencesSchema = z
  .object({
    importActivitiesEnabled: z.boolean().optional(),
    /** Applies to what is imported next: nothing already saved is deleted */
    excludedSports: excludedSportsSchema.optional(),
    exportWorkoutsEnabled: z.boolean().optional(),
    importMetricsEnabled: z.boolean().optional(),
    activityDescriptionEnabled: z.boolean().optional(),
    /** null: the user's language */
    activityDescriptionLanguage: emailLanguageSchema.nullable().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: 'At least one preference must be provided',
    path: [],
  });

export type ProviderPreferencesDto = z.infer<typeof providerPreferencesSchema>;

/**
 * A historical import limited to the last months, as the onboarding asks:
 * the whole history costs provider quota that is shared by every user.
 * Without it, the import goes as far back as the provider allows.
 */
export const importAllActivitiesDtoSchema = z
  .object({ months: z.number().int().min(1).max(24).optional() })
  .optional();
export type ImportAllActivitiesDto = z.infer<
  typeof importAllActivitiesDtoSchema
>;
