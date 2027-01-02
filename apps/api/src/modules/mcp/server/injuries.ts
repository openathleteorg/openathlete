import { z } from 'zod';

import { painOutOf10 } from '@openathlete/shared';

/**
 * How an injury entry reads for agents: pain out of 10, the day it was
 * reported read in the athlete's time zone. The id is what update_injury and
 * delete_injury take, so an agent that read the log can act on a row.
 */
// A fresh schema per call: a shared instance becomes a relative $ref in the
// JSON schema, which some MCP clients do not resolve
export const injurySchema = (mentionsWriteTools = true) =>
  z.object({
    injuryId: z
      .number()
      .describe(
        mentionsWriteTools
          ? 'Use as injuryId in update_injury and delete_injury'
          : 'Id of the entry',
      ),
    location: z.string(),
    painScore: z.number().describe('0-10'),
    status: z.string(),
    reportedOn: z.string(),
    context: z.string(),
  });

export const injuriesSchema = (mentionsWriteTools: boolean) =>
  z.array(injurySchema(mentionsWriteTools));

type StoredInjury = {
  athleteInjuryId: number;
  location: string;
  painScore: number;
  status: string;
  context: string;
  createdAt: Date;
};

export const toInjury = (
  injury: StoredInjury,
  day: (instant: Date) => string,
) => ({
  injuryId: injury.athleteInjuryId,
  location: injury.location,
  painScore: painOutOf10(injury.painScore),
  status: injury.status,
  reportedOn: day(injury.createdAt),
  context: injury.context,
});
