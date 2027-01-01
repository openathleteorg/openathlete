import { z } from 'zod';

import {
  readinessDtoSchema,
  readinessSignalSchema,
} from './coach-dashboard.dto';

const ISO_WEEK = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;

export const staffReportQuerySchema = z.object({
  /** YYYY-Www; the last finished week when left out */
  week: z.string().regex(ISO_WEEK).optional(),
});
export type StaffReportQuery = z.infer<typeof staffReportQuerySchema>;

/** What changed in the week, beyond today's state */
export const staffReportMoveSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('weight'),
    /** Ratio: 0.025 for +2.5% */
    change: z.number(),
    from: z.number(),
    to: z.number(),
  }),
  /** Under the norm on every day of the week with a value */
  z.object({ kind: z.literal('hrv_low') }),
  z.object({
    kind: z.literal('pain'),
    location: z.string(),
    /** Out of 10 */
    painScore: z.number(),
  }),
  z.object({
    kind: z.literal('questionnaires'),
    answered: z.number(),
    total: z.number(),
  }),
]);
export type StaffReportMoveDto = z.infer<typeof staffReportMoveSchema>;

export const staffReportAthleteSchema = z.object({
  athleteId: z.number(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  level: readinessDtoSchema.shape.level,
  /** The signals out of the norm and not marked seen, worst first */
  reasons: z.array(readinessSignalSchema),
  moves: z.array(staffReportMoveSchema),
  missed: z.number(),
  /** Ratio above the usual weekly load, when sharply up */
  loadRise: z.number().nullable(),
  answers: z.number(),
});
export type StaffReportAthleteDto = z.infer<typeof staffReportAthleteSchema>;

export const staffReportCountsSchema = z.object({
  alert: z.number(),
  watch: z.number(),
  ok: z.number(),
  unknown: z.number(),
});
export type StaffReportCountsDto = z.infer<typeof staffReportCountsSchema>;

export const staffReportGroupSchema = z.object({
  /** null: the athletes in none of the coach's groups */
  athleteGroupId: z.number().nullable(),
  name: z.string().nullable(),
  counts: staffReportCountsSchema,
  athleteIds: z.array(z.number()),
});
export type StaffReportGroupDto = z.infer<typeof staffReportGroupSchema>;

export const staffReportDtoSchema = z.object({
  week: z.string(),
  /** Monday and Sunday of the week */
  from: z.string(),
  to: z.string(),
  /** The day the state is read: the Sunday, or today in an unfinished week */
  asOf: z.string(),
  counts: staffReportCountsSchema,
  /** Every athlete the coach follows, the ones to look at first */
  athletes: z.array(staffReportAthleteSchema),
  /** Empty when the coach has no groups */
  groups: z.array(staffReportGroupSchema),
  /** Garmin data feeds what the report shows: it says so */
  garmin: z.boolean(),
});
export type StaffReportDto = z.infer<typeof staffReportDtoSchema>;
