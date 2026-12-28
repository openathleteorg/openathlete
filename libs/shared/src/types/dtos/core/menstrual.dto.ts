import { z } from 'zod';

import type { ConnectorProvider } from '../../../entities';
import type { MenstrualCycleSummary } from '../../../utils/menstrual-cycle';
import { MENSTRUAL_FLOW, MENSTRUAL_SYMPTOM } from '../../misc';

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
  }, 'This day does not exist');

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

/** Replaces what was noted that day */
export const saveMenstrualDayLogDtoSchema = z
  .object({
    date: dateKey,
    flow: z.nativeEnum(MENSTRUAL_FLOW).nullable().default(null),
    symptoms: z
      .array(z.nativeEnum(MENSTRUAL_SYMPTOM))
      .max(Object.keys(MENSTRUAL_SYMPTOM).length)
      .default([])
      .transform((symptoms) => [...new Set(symptoms)]),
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

export interface MenstrualDayLogDto {
  menstrualDayLogId: number;
  date: string;
  flow: MENSTRUAL_FLOW | null;
  symptoms: MENSTRUAL_SYMPTOM[];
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
