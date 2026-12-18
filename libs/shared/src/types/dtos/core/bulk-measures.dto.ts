import { z } from 'zod';

import { METRIC_TYPE } from '../../misc/core/metric-type.enum';
import { CUSTOM_METRIC_KEY } from './coach-dashboard-settings.dto';
import { isMetricValueAllowed } from './metric.dto';

/** A squad at most, and the measures of one session */
export const MAX_BULK_ATHLETES = 200;
export const MAX_BULK_KEYS = 10;

/** A metric type, or custom:<id> for a coach's own measure */
export const bulkMeasureKeySchema = z.union([
  z.nativeEnum(METRIC_TYPE),
  z.string().regex(CUSTOM_METRIC_KEY),
]);

export const saveBulkMeasuresDtoSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** Replace values a device imported that day; refused cells otherwise */
    overwriteDevice: z.boolean().default(false),
    cells: z
      .array(
        z.object({
          athleteId: z.number().int().positive(),
          key: bulkMeasureKeySchema,
          value: z.number().finite(),
        }),
      )
      .min(1)
      .max(MAX_BULK_ATHLETES * MAX_BULK_KEYS),
  })
  .refine(
    ({ cells }) =>
      new Set(cells.map((cell) => cell.athleteId)).size <= MAX_BULK_ATHLETES,
    { message: `At most ${MAX_BULK_ATHLETES} athletes` },
  )
  .refine(
    ({ cells }) => new Set(cells.map((cell) => cell.key)).size <= MAX_BULK_KEYS,
    { message: `At most ${MAX_BULK_KEYS} measures` },
  )
  // The same limits as one value typed in; a coach's measure has none
  .refine(
    ({ cells }) =>
      cells.every(
        (cell) =>
          CUSTOM_METRIC_KEY.test(cell.key) ||
          isMetricValueAllowed(cell.key as METRIC_TYPE, cell.value),
      ),
    { message: 'A value is out of its limits' },
  );
export type SaveBulkMeasuresDto = z.infer<typeof saveBulkMeasuresDtoSchema>;

/**
 * - saved: written
 * - unchanged: already that value
 * - device: a device imported that day's value; resend with overwriteDevice
 * - forbidden: not an athlete this coach follows, or not their measure
 */
export const BULK_CELL_STATUSES = [
  'saved',
  'unchanged',
  'device',
  'forbidden',
] as const;
export type BulkCellStatus = (typeof BULK_CELL_STATUSES)[number];

export interface BulkMeasuresResultDto {
  /** What to undo; null when nothing was written */
  batchId: number | null;
  cells: { athleteId: number; key: string; status: BulkCellStatus }[];
}

/** The latest value of each measure, per athlete, before typing new ones */
export type BulkLatestDto = Record<
  number,
  Record<string, { value: number; date: string }>
>;

/** How long after saving the coach can still undo a bulk entry */
export const BULK_UNDO_MINUTES = 10;
