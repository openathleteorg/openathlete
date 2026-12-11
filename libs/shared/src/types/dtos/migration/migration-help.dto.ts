import { z } from 'zod';

import { coachCurrentToolSchema } from '../auth/training-profile.dto';

/** A coach asks the instance's team to move their team over with them */
export const migrationHelpRequestSchema = z.object({
  tool: coachCurrentToolSchema,
  athleteCount: z.number().int().min(1).max(1000),
  /** They can export from their tool: the team asks for the file by email */
  hasExport: z.boolean(),
});
export type MigrationHelpRequestDto = z.infer<
  typeof migrationHelpRequestSchema
>;
