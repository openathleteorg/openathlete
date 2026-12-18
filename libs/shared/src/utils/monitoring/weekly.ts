import type {
  MonitoringSeriesDto,
  MonitoringViewDto,
} from '../../types/dtos/core/monitoring-view.dto';

const DAY_MS = 86_400_000;
const toDay = (time: number) => new Date(time).toISOString().slice(0, 10);
const timeOf = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** The Monday of a day's week */
export const weekStartOf = (day: string) => {
  const time = timeOf(day);
  const weekday = (new Date(time).getUTCDay() + 6) % 7;
  return toDay(time - weekday * DAY_MS);
};

/** ISO 8601 week of a day, as YYYY-Www */
export function isoWeekOf(day: string): string {
  const time = timeOf(day);
  const weekday = (new Date(time).getUTCDay() + 6) % 7;
  // The week belongs to the year of its Thursday
  const thursday = new Date(time + (3 - weekday) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week =
    Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS / 7) + 1;
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** The Monday of an ISO week YYYY-Www, or null when it is not one */
export function isoWeekStart(week: string): string | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!match) return null;
  const [year, number] = [Number(match[1]), Number(match[2])];
  // 4 January is always in week 1
  const start = timeOf(weekStartOf(toDay(Date.UTC(year, 0, 4))));
  const day = toDay(start + (number - 1) * 7 * DAY_MS);
  return number >= 1 && isoWeekOf(day) === week ? day : null;
}

export interface MonitoringWeekRow {
  week: string;
  /** Monday, YYYY-MM-DD */
  start: string;
  /** Training load of the week's days */
  load: number;
  /** Form at the week's last day with load data */
  tsb: number | null;
  /** The mean of each series over the week, by key; null without a value */
  values: Record<string, number | null>;
}

const average = (values: number[]) =>
  values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null;

/** The view's days summed and averaged per ISO week, oldest first */
export function monitoringWeeks(
  view: Pick<MonitoringViewDto, 'from' | 'to' | 'load' | 'series'>,
): MonitoringWeekRow[] {
  const rows: MonitoringWeekRow[] = [];
  for (
    let start = weekStartOf(view.from);
    start <= view.to;
    start = toDay(timeOf(start) + 7 * DAY_MS)
  ) {
    const end = toDay(timeOf(start) + 6 * DAY_MS);
    const inWeek = (day: string) =>
      day >= start && day <= end && day >= view.from && day <= view.to;
    const load = view.load.filter((day) => inWeek(day.day));
    rows.push({
      week: isoWeekOf(start),
      start,
      load: Math.round(load.reduce((sum, day) => sum + day.load, 0)),
      tsb: load.at(-1)?.tsb ?? null,
      values: Object.fromEntries(
        view.series.map((series: MonitoringSeriesDto) => [
          series.key,
          average(
            series.points
              .filter((point) => inWeek(point.day))
              .map((point) => point.value),
          ),
        ]),
      ),
    });
  }
  return rows;
}
