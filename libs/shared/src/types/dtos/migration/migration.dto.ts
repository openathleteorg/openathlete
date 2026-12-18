import { z } from 'zod';

/** Mirrors the database enum `MigrationSource` */
export enum MIGRATION_SOURCE {
  TRAININGPEAKS = 'TRAININGPEAKS',
  INTERVALS_ICU = 'INTERVALS_ICU',
  NOLIO = 'NOLIO',
  GARMIN = 'GARMIN',
  STRAVA = 'STRAVA',
  /**
   * Files from any tool: structured workouts (.zwo, .fit, .erg, .mrc) and
   * recorded activities (.fit, .gpx, .tcx)
   */
  FILES = 'FILES',
  /**
   * A platform we have no reader for, or the user does not know: read as
   * files, and the instance's team takes it from there
   */
  OTHER = 'OTHER',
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

/**
 * Failures the user can fix: another export, another key. Anything else
 * is ours, and goes to review instead
 */
export const MIGRATION_FAILURES = [
  'archive_too_large',
  'api_key_refused',
  'files_expired',
] as const;
export type MigrationFailure = (typeof MIGRATION_FAILURES)[number];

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
  /**
   * Recorded activities (FIT, GPX, TCX). Absent from previews made before
   * archives brought them. Those the athlete's watch already synced count
   * as new here, and are skipped when imported
   */
  activities: countSchema.optional(),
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
  /** Absent from reports made before archives brought activities */
  activities: z.number().int().optional(),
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
  /** Why a FAILED import failed, when the user can do something about it */
  failure: z.enum(MIGRATION_FAILURES).nullable(),
  preview: migrationPreviewSchema.nullable(),
  report: migrationReportSchema.nullable(),
  createdAt: z.coerce.date(),
  completedAt: z.coerce.date().nullable(),
  /** The user asked the instance's team to handle it */
  assisted: z.boolean(),
});
export type MigrationImportDto = z.infer<typeof migrationImportSchema>;

/** Form fields sent with the uploaded files */
export const createMigrationImportSchema = z.object({
  source: z.nativeEnum(MIGRATION_SOURCE),
  /** A coach importing for an athlete they follow; the uploader otherwise */
  athleteId: z.coerce.number().int().positive().optional(),
  /** intervals.icu: the user's personal API key, read instead of files */
  apiKey: z.string().trim().min(8).max(200).optional(),
  /**
   * intervals.icu: the athlete to read ("i12345"), when a coach's key reads
   * an athlete they coach; the key's owner otherwise
   */
  externalAthleteId: z
    .string()
    .trim()
    .regex(/^i?\d{1,12}$/)
    .optional(),
  /** Library only: templates, no calendar */
  libraryOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((value) => value === true || value === 'true'),
  /**
   * The instance's team handles it: it is told at once, whatever the
   * analysis finds. Only where the instance offers it (`migrationHelp`)
   */
  assisted: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((value) => value === true || value === 'true'),
  /** What the user tells the team with the upload */
  note: z.string().trim().max(2000).optional(),
});
/** Sources read through an API key rather than uploaded files */
export const MIGRATION_API_SOURCES: readonly MIGRATION_SOURCE[] = [
  MIGRATION_SOURCE.INTERVALS_ICU,
];

export type CreateMigrationImportDto = z.infer<
  typeof createMigrationImportSchema
>;

/** Total size of one upload, all files together */
export const MAX_MIGRATION_UPLOAD_BYTES = 512 * 1024 * 1024;
/** Files per upload: TrainingPeaks exports a year per zip */
export const MAX_MIGRATION_UPLOAD_FILES = 20;
