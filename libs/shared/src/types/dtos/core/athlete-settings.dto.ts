import { z } from 'zod';

import { METRIC_TYPE } from '../../misc';

export const updateAthleteSettingsDtoSchema = z.object({
  requireRpe: z.boolean().optional(),
  requireComment: z.boolean().optional(),
  requireFeedbackQuestions: z.boolean().optional(),
  pinnedMetrics: z
    .array(z.nativeEnum(METRIC_TYPE))
    .max(Object.values(METRIC_TYPE).length)
    .optional(),
  dismissedRecordSuspects: z
    .array(z.number().int().positive())
    .max(5000)
    .optional(),
  /**
   * Place whose forecast the calendar shows. Absent: left as it is. Null:
   * cleared, no weather in the calendar. A name needs its coordinates: the
   * settings' picker resolves them, the API never geocodes on its own.
   */
  weatherLocationName: z.string().trim().min(1).max(120).nullable().optional(),
  weatherLocationLatitude: z.number().min(-90).max(90).optional(),
  weatherLocationLongitude: z.number().min(-180).max(180).optional(),
  /** Whether the calendar shows the forecast of that place */
  weatherLocationEnabled: z.boolean().optional(),
});

export type UpdateAthleteSettingsDto = z.infer<
  typeof updateAthleteSettingsDtoSchema
>;
