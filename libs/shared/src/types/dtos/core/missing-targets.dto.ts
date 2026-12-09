import { z } from 'zod';

import { METRIC_TYPE, TRAINING_ZONE_TYPE } from '../../misc';

/** Error code of the 422 refusing a session some athletes lack targets for */
export const MISSING_ATHLETE_TARGETS_ERROR = 'MISSING_ATHLETE_TARGETS';

/** What a session needs from an athlete and the athlete does not have */
export const missingTargetSchema = z.discriminatedUnion('kind', [
  /** The threshold a percentage target is relative to (FTP, max HR...) */
  z.object({
    kind: z.literal('metric'),
    metricType: z.nativeEnum(METRIC_TYPE),
  }),
  /** A zone of this type and name; both null for a zone that no longer exists */
  z.object({
    kind: z.literal('zone'),
    zoneType: z.nativeEnum(TRAINING_ZONE_TYPE).nullable(),
    name: z.string().nullable(),
  }),
]);
export type MissingTarget = z.infer<typeof missingTargetSchema>;

export const athleteMissingTargetsSchema = z.object({
  athleteId: z.number(),
  firstName: z.string(),
  lastName: z.string(),
  missing: z.array(missingTargetSchema).min(1),
});
export type AthleteMissingTargets = z.infer<typeof athleteMissingTargetsSchema>;

/**
 * Body of the 422 the API answers when it places sessions on athletes and
 * some lack what the targets refer to. Nothing was written.
 */
export const missingAthleteTargetsErrorSchema = z.object({
  statusCode: z.literal(422),
  code: z.literal(MISSING_ATHLETE_TARGETS_ERROR),
  message: z.string(),
  athletes: z.array(athleteMissingTargetsSchema).min(1),
});
export type MissingAthleteTargetsError = z.infer<
  typeof missingAthleteTargetsErrorSchema
>;
