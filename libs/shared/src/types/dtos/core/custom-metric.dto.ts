import { z } from 'zod';

import { MetricProfile } from '../../../utils/monitoring/metric-profile';

export const CUSTOM_METRIC_DIRECTIONS = ['UP', 'DOWN', 'NEUTRAL'] as const;
export type CustomMetricDirection = (typeof CUSTOM_METRIC_DIRECTIONS)[number];

/** A coach follows a handful of measures; past that, archive some */
export const MAX_CUSTOM_METRICS = 50;

/**
 * Measures coaches take most often, ready to add. Names are translated in
 * the app (`custom_template_<id>`); the bounds catch typing slips.
 */
export const CUSTOM_METRIC_TEMPLATES = [
  {
    id: 'skinfolds7',
    unit: 'mm',
    direction: 'NEUTRAL',
    decimals: 1,
    min: 20,
    max: 300,
  },
  { id: 'cmj', unit: 'cm', direction: 'UP', decimals: 1, min: 5, max: 100 },
  { id: 'grip', unit: 'kg', direction: 'UP', decimals: 1, min: 5, max: 120 },
  {
    id: 'urine_color',
    unit: '',
    direction: 'DOWN',
    decimals: 0,
    min: 1,
    max: 8,
  },
  {
    id: 'waist',
    unit: 'cm',
    direction: 'NEUTRAL',
    decimals: 1,
    min: 40,
    max: 200,
  },
  {
    id: 'sprint30',
    unit: 's',
    direction: 'DOWN',
    decimals: 2,
    min: 3,
    max: 10,
  },
] as const satisfies readonly {
  id: string;
  unit: string;
  direction: CustomMetricDirection;
  decimals: number;
  min: number;
  max: number;
}[];
export type CustomMetricTemplateId =
  (typeof CUSTOM_METRIC_TEMPLATES)[number]['id'];

export const customMetricTemplate = (id: string | null | undefined) =>
  CUSTOM_METRIC_TEMPLATES.find((template) => template.id === id) ?? null;

export const createCustomMetricDtoSchema = z.object({
  name: z.string().trim().min(1).max(60),
  unit: z.string().trim().max(12).default(''),
  direction: z.enum(CUSTOM_METRIC_DIRECTIONS).default('NEUTRAL'),
  decimals: z.number().int().min(0).max(3).default(1),
  athleteCanLog: z.boolean().default(false),
  template: z
    .enum(
      CUSTOM_METRIC_TEMPLATES.map((template) => template.id) as [
        CustomMetricTemplateId,
        ...CustomMetricTemplateId[],
      ],
    )
    .nullable()
    .optional(),
});
export type CreateCustomMetricDto = z.infer<typeof createCustomMetricDtoSchema>;

export const updateCustomMetricDtoSchema = createCustomMetricDtoSchema
  .omit({ template: true })
  .partial()
  .extend({
    /** Archived: off the entry grid and the columns, values kept */
    archived: z.boolean().optional(),
  });
export type UpdateCustomMetricDto = z.infer<typeof updateCustomMetricDtoSchema>;

export interface CustomMetricDto {
  customMetricId: number;
  name: string;
  unit: string;
  direction: CustomMetricDirection;
  decimals: number;
  athleteCanLog: boolean;
  template: string | null;
  archived: boolean;
  /** Values recorded, all athletes together: what deleting it erases */
  valueCount: number;
}

/** A coach's measure as an athlete sees it, with their own values */
export interface AthleteCustomMetricDto {
  customMetricId: number;
  name: string;
  unit: string;
  direction: CustomMetricDirection;
  decimals: number;
  athleteCanLog: boolean;
  coachName: string;
  values: { date: string; value: number }[];
}

export const saveCustomMetricValueDtoSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  value: z.number().finite(),
});
export type SaveCustomMetricValueDto = z.infer<
  typeof saveCustomMetricValueDtoSchema
>;

/**
 * How the monitoring reads a coach's measure. Tests are taken weekly or
 * monthly, not daily: the latest value of two weeks is compared with the
 * values of the 60 days before, from three of them. A neutral measure is
 * shown as a trend and never raises a level.
 */
export function customMetricProfile(metric: {
  direction: CustomMetricDirection;
  decimals: number;
  template?: string | null;
}): MetricProfile {
  const template = customMetricTemplate(metric.template);
  return {
    direction:
      metric.direction === 'UP'
        ? 'up'
        : metric.direction === 'DOWN'
          ? 'down'
          : 'neutral',
    transform: 'none',
    window: 14,
    minCurrentValues: 1,
    current: 'latest',
    baselineDays: 60,
    minBaselineValues: 3,
    minAlertDelta: 0,
    alerts: metric.direction !== 'NEUTRAL',
    zeroMeansMissing: false,
    plausibleMin: template?.min ?? -Infinity,
    plausibleMax: template?.max ?? Infinity,
    decimals: metric.decimals,
  };
}
