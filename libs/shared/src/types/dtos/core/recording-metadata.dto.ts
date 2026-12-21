import { z } from 'zod';

export const recordingEquipmentRoleSchema = z.enum([
  'power',
  'heart_rate',
  'speed',
  'cadence',
  'speed_cadence',
  'trainer',
  'unknown',
]);
export type RecordingEquipmentRole = z.infer<
  typeof recordingEquipmentRoleSchema
>;

const name = z.string().trim().min(1).max(64);
export const recordingMetadataSchema = z
  .object({
    version: z.literal(1),
    appName: name.optional(),
    connectedEquipment: z
      .array(
        z
          .object({
            role: recordingEquipmentRoleSchema,
            name,
          })
          .strict(),
      )
      .max(10)
      .refine(
        (entries) =>
          new Set(
            entries.map(({ role, name }) =>
              JSON.stringify([role, name.toLowerCase()]),
            ),
          ).size === entries.length,
      )
      .optional(),
    barometer: z.literal(true).optional(),
  })
  .strict();

export type RecordingMetadata = z.infer<typeof recordingMetadataSchema>;

export function readRecordingMetadata(
  value: unknown,
): RecordingMetadata | null {
  const result = recordingMetadataSchema.safeParse(value);
  return result.success ? result.data : null;
}
