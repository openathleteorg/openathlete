import { z } from 'zod';

import type { ConnectorProvider } from '../../../entities';
import type { MenstrualCycleSummary } from '../../../utils/menstrual-cycle';
import {
  MENSTRUAL_FLOW,
  MENSTRUAL_SYMPTOM,
  MENSTRUAL_SYMPTOM_SEVERITY,
} from '../../misc';

/** `code` of the 403 when the athlete has not turned the tracking on */
export const MENSTRUAL_TRACKING_OFF_ERROR = 'MENSTRUAL_TRACKING_OFF';

/** A day of the athlete's calendar. Refuses days that do not exist */
const dateKey = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a date as YYYY-MM-DD')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return (
      !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    );
  }, 'This day does not exist')
  .refine((value) => value >= '1900-01-01', 'This day is too long ago');

export const updateMenstrualSettingsDtoSchema = z
  .object({
    enabled: z.boolean(),
    /** Null: the athlete would rather not say */
    hormonalContraception: z.boolean().nullable(),
    aiEnabled: z.boolean(),
    alertsPaused: z.boolean(),
  })
  .partial();

export const createMenstrualPeriodDtoSchema = z.object({
  startDate: dateKey,
  /** Left out while the period lasts */
  endDate: dateKey.nullable().optional(),
});

export const updateMenstrualPeriodDtoSchema =
  createMenstrualPeriodDtoSchema.partial();

const symptomSchema = z.object({
  symptom: z.nativeEnum(MENSTRUAL_SYMPTOM),
  severity: z
    .number()
    .int()
    .min(MENSTRUAL_SYMPTOM_SEVERITY.ABSENT)
    .max(MENSTRUAL_SYMPTOM_SEVERITY.SEVERE),
});

/**
 * Replaces what was noted that day. What is left out was not recorded: a flow
 * of NONE or a severity of 0 says there was nothing.
 */
export const saveMenstrualDayLogDtoSchema = z
  .object({
    date: dateKey,
    flow: z.nativeEnum(MENSTRUAL_FLOW).nullable().default(null),
    symptoms: z
      .array(symptomSchema)
      .max(Object.keys(MENSTRUAL_SYMPTOM).length)
      // Two severities for one symptom: no telling which one is meant
      .refine(
        (symptoms) =>
          new Set(symptoms.map(({ symptom }) => symptom)).size ===
          symptoms.length,
        'Give each symptom once',
      )
      .default([]),
  })
  .refine((log) => log.flow !== null || log.symptoms.length > 0, {
    message: 'Give a flow or a symptom, or delete the entry',
  });

export const menstrualRangeDtoSchema = z
  .object({ from: dateKey, to: dateKey })
  .partial()
  .refine(({ from, to }) => !from || !to || from <= to, {
    message: 'from must not be after to',
  });

export type UpdateMenstrualSettingsDto = z.infer<
  typeof updateMenstrualSettingsDtoSchema
>;
export type CreateMenstrualPeriodDto = z.infer<
  typeof createMenstrualPeriodDtoSchema
>;
export type UpdateMenstrualPeriodDto = z.infer<
  typeof updateMenstrualPeriodDtoSchema
>;
export type SaveMenstrualDayLogDto = z.infer<
  typeof saveMenstrualDayLogDtoSchema
>;
export type MenstrualRangeDto = z.infer<typeof menstrualRangeDtoSchema>;

/** The athlete's own settings: no coach ever gets them */
export interface MenstrualSettingsDto {
  enabled: boolean;
  hormonalContraception: boolean | null;
  aiEnabled: boolean;
  alertsPaused: boolean;
  /** Whether anything is stored, so the app can offer to delete it */
  hasData: boolean;
}

export interface MenstrualPeriodDto {
  menstrualPeriodId: number;
  startDate: string;
  endDate: string | null;
  source: ConnectorProvider | null;
}

export type MenstrualDaySymptomDto = z.infer<typeof symptomSchema>;

export interface MenstrualDayLogDto {
  menstrualDayLogId: number;
  date: string;
  /** Null: not recorded. NONE: no bleeding */
  flow: MENSTRUAL_FLOW | null;
  /** Only the symptoms the athlete rated, 0 included */
  symptoms: MenstrualDaySymptomDto[];
}

/** What the athlete, or a coach they share with, reads */
export interface MenstrualCycleDto {
  periods: MenstrualPeriodDto[];
  dayLogs: MenstrualDayLogDto[];
  /** As of the athlete's today, whatever the range asked for */
  summary: MenstrualCycleSummary;
}

export interface MenstrualShareDto {
  coachUserId: number;
  firstName: string;
  lastName: string;
  grantedAt: Date;
}
