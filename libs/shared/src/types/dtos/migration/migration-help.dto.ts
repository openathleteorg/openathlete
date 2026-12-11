import { z } from 'zod';

import { coachCurrentToolSchema } from '../auth/training-profile.dto';

/** A coach asks the instance's team to move their team over with them */
export const migrationHelpRequestSchema = z.object({
  tool: coachCurrentToolSchema,
  athleteCount: z.number().int().min(1).max(1000),
  /** They can export from their tool: the team asks for the file by email */
  hasExport: z.boolean(),
  /** Where the coach opened the form, for the analytics only */
  source: z
    .string()
    .regex(/^[a-z_]{1,40}$/)
    .optional(),
});
export type MigrationHelpRequestDto = z.infer<
  typeof migrationHelpRequestSchema
>;
