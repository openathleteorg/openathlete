import { z } from 'zod';

/** Mirrors the database enum `MigrationSource` */
export enum MIGRATION_SOURCE {
  TRAININGPEAKS = 'TRAININGPEAKS',
  INTERVALS_ICU = 'INTERVALS_ICU',
  NOLIO = 'NOLIO',
  GARMIN = 'GARMIN',
  STRAVA = 'STRAVA',
  /** Workout files (.zwo, .fit, .erg, .mrc) from any tool */
  FILES = 'FILES',
}

/** Mirrors the database enum `MigrationStatus` */
export enum MIGRATION_STATUS {
  PENDING = 'PENDING',
  ANALYZING = 'ANALYZING',
  READY = 'READY',
  IMPORTING = 'IMPORTING',
  DONE = 'DONE',
  /**
   * We could not read all of it. The user is told it takes up to a day: a
   * maintainer adapts the importer and runs it again
   */
  NEEDS_REVIEW = 'NEEDS_REVIEW',
  FAILED = 'FAILED',
  UNDONE = 'UNDONE',
}

const countSchema = z.object({
  /** Not imported yet */
  new: z.number().int(),
  /** Already imported, or a value the athlete already has: left as it is */
  existing: z.number().int(),
});

const warningGroupSchema = z.object({
  /** ramp_as_range, zone_as_text, threshold_pace_as_text… */
  code: z.string(),
  count: z.number().int(),
  /** Up to three places, "file: detail" */
  examples: z.array(z.string()),
});

const unreadableSchema = z.object({
  file: z.string(),
  reason: z.string(),
});

export const migrationPreviewSchema = z.object({
  folders: countSchema,
  templates: countSchema,
  sessions: countSchema,
  metrics: countSchema,
  /** The first and last day of the sessions, YYYY-MM-DD */
  firstDate: z.string().nullable(),
  lastDate: z.string().nullable(),
  warnings: z.array(warningGroupSchema),
  unreadable: z.array(unreadableSchema),
  unreadableCount: z.number().int(),
});
export type MigrationPreviewDto = z.infer<typeof migrationPreviewSchema>;

const createdSchema = z.object({
  folders: z.number().int(),
  templates: z.number().int(),
  sessions: z.number().int(),
  metrics: z.number().int(),
});

export const migrationReportSchema = z.object({
  created: createdSchema,
  skipped: createdSchema,
  failed: z.array(
    z.object({
      kind: z.string(),
      externalId: z.string(),
      reason: z.string(),
    }),
  ),
  warnings: z.array(warningGroupSchema),
  unreadableCount: z.number().int(),
});
export type MigrationReportDto = z.infer<typeof migrationReportSchema>;

export const migrationImportSchema = z.object({
  migrationImportId: z.number().int(),
  source: z.nativeEnum(MIGRATION_SOURCE),
  status: z.nativeEnum(MIGRATION_STATUS),
  /** Whose calendar receives it; null for a library-only import */
  athleteId: z.number().int().nullable(),
  fileNames: z.array(z.string()),
  bytes: z.number().int(),
  preview: migrationPreviewSchema.nullable(),
  report: migrationReportSchema.nullable(),
  createdAt: z.coerce.date(),
  completedAt: z.coerce.date().nullable(),
});
export type MigrationImportDto = z.infer<typeof migrationImportSchema>;

/** Form fields sent with the uploaded files */
export const createMigrationImportSchema = z.object({
  source: z.nativeEnum(MIGRATION_SOURCE),
  /** A coach importing for an athlete they follow; the uploader otherwise */
  athleteId: z.coerce.number().int().positive().optional(),
  /** Library only: templates, no calendar */
  libraryOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((value) => value === true || value === 'true'),
});
export type CreateMigrationImportDto = z.infer<
  typeof createMigrationImportSchema
>;

/** Total size of one upload, all files together */
export const MAX_MIGRATION_UPLOAD_BYTES = 512 * 1024 * 1024;
/** Files per upload: TrainingPeaks exports a year per zip */
export const MAX_MIGRATION_UPLOAD_FILES = 20;
