import { z } from 'zod';

/** Twelve weeks and the days of a started week */
export const MONITORING_RANGE_MAX_DAYS = 91;

const dayKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

export const monitoringViewQuerySchema = z
  .object({ from: dayKeySchema, to: dayKeySchema })
  .refine(({ from, to }) => to >= from, { message: 'to before from' })
  .refine(
    ({ from, to }) =>
      dayNumber(to) - dayNumber(from) < MONITORING_RANGE_MAX_DAYS,
    { message: `At most ${MONITORING_RANGE_MAX_DAYS} days` },
  );
export type MonitoringViewQuery = z.infer<typeof monitoringViewQuerySchema>;

/** The athlete's usual band on a day, from the values before it */
export interface MonitoringBandPoint {
  day: string;
  low: number;
  high: number;
}

export interface MonitoringSeriesDto {
  /** A metric type, or custom:<id> */
  key: string;
  /** A custom measure's name and unit; built-in metrics are labelled by the app */
  label: string | null;
  unit: string | null;
  decimals: number | null;
  direction: 'up' | 'down' | 'neutral';
  points: { day: string; value: number }[];
  band: MonitoringBandPoint[];
}

export interface MonitoringLoadDay {
  /** UTC day, as training load is bucketed */
  day: string;
  load: number;
  ctl: number;
  atl: number;
  tsb: number;
}

export interface MonitoringViewDto {
  athleteId: number;
  firstName: string | null;
  lastName: string | null;
  /** The athlete's calendar day */
  today: string;
  from: string;
  to: string;
  load: MonitoringLoadDay[];
  series: MonitoringSeriesDto[];
}
