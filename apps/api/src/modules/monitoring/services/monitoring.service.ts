import { Injectable } from '@nestjs/common';

import {
  MONITORED_METRIC_TYPES,
  MetricPoint,
  MetricProfile,
  READINESS_HISTORY_DAYS,
  ReadinessDto,
  ReadinessInputs,
  ReadinessSignal,
  assessReadiness,
  customMetricKey,
} from '@openathlete/shared';

import {
  addDaysToDateKey,
  validTimeZone,
  zonedClock,
} from 'src/common/utils/time-zone';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { CustomMetricService } from './custom-metric.service';

/** Days of values the panel's mini chart shows */
const RECENT_DAYS = 14;

export interface MonitoredAthlete {
  athleteId: number;
  timeZone: string | null;
}

/** A coach's own measurement, as the monitoring reads it */
export interface CustomSeries {
  customMetricId: number;
  name: string;
  unit: string;
  decimals: number;
  profile: MetricProfile;
  series: MetricPoint[];
}

export interface AthleteSeries {
  today: string;
  /** Metric type, or custom:<id>, to its values oldest first */
  metrics: Map<string, MetricPoint[]>;
  custom: CustomSeries[];
  /** Provider of the newest value, null when entered by hand */
  latestSource: string | null;
  latestDay: string | null;
  hasDevice: boolean;
}

export type ReadinessExtras = Pick<
  ReadinessInputs,
  'tsb' | 'pains' | 'questionnaires'
>;

interface MetricRow {
  athleteId: number;
  type: string;
  day: string;
  value: number;
  source: string | null;
}

/**
 * Reads the monitored metrics of many athletes at once and turns them into
 * readiness signals (libs/shared/src/utils/monitoring). One query for every
 * athlete, then everything in memory: the dashboard asks for 150 athletes.
 */
@Injectable()
export class MonitoringService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customMetrics: CustomMetricService,
  ) {}

  /** The latest value of each of the coach's measures, per athlete */
  latestCustomValues(coachUserId: number, athleteIds: number[]) {
    return this.customMetrics.latestFor(coachUserId, athleteIds);
  }

  /** The athlete's calendar day at `now` */
  todayOf(athlete: MonitoredAthlete, now: Date): string {
    return zonedClock(now, validTimeZone(athlete.timeZone)).date;
  }

  async loadSeries(
    athletes: MonitoredAthlete[],
    now: Date,
    coachUserId: number,
    types: readonly string[] = MONITORED_METRIC_TYPES,
  ): Promise<Map<number, AthleteSeries>> {
    const result = new Map<number, AthleteSeries>();
    if (!athletes.length) return result;
    const todays = new Map(
      athletes.map((athlete) => [
        athlete.athleteId,
        this.todayOf(athlete, now),
      ]),
    );
    const earliest = [...todays.values()].sort()[0];
    const from = new Date(
      `${addDaysToDateKey(earliest, -(READINESS_HISTORY_DAYS - 1))}T00:00:00Z`,
    );
    const athleteIds = athletes.map((athlete) => athlete.athleteId);
    const [rows, custom] = await Promise.all([
      // Raw: tens of thousands of rows for a big roster, which Prisma's row
      // mapping alone takes longer to build than the query takes to run
      this.prisma.$queryRaw<MetricRow[]>`
        SELECT athlete_id AS "athleteId", type::text AS type,
          to_char(date, 'YYYY-MM-DD') AS day, value, source::text AS source
        FROM athlete_metric
        WHERE athlete_id = ANY(${athleteIds}::int[])
          AND type::text = ANY(${[...types]}::text[])
          AND date >= ${from}::date
        ORDER BY date`,
      this.customMetrics.seriesFor(coachUserId, athleteIds, from),
    ]);

    for (const athleteId of athleteIds) {
      result.set(athleteId, {
        today: todays.get(athleteId) as string,
        metrics: new Map(),
        custom: custom.get(athleteId) ?? [],
        latestSource: null,
        latestDay: null,
        hasDevice: false,
      });
    }
    for (const row of rows) {
      const entry = result.get(row.athleteId);
      if (!entry) continue;
      const { day } = row;
      if (day > entry.today) continue;
      const series = entry.metrics.get(row.type) ?? [];
      series.push({ day, value: row.value });
      entry.metrics.set(row.type, series);
      if (row.source) entry.hasDevice = true;
      if (!entry.latestDay || day >= entry.latestDay) {
        entry.latestDay = day;
        entry.latestSource = row.source ?? null;
      }
    }
    return result;
  }

  /** Readiness of one athlete from loaded series */
  assess(series: AthleteSeries, extras: ReadinessExtras = {}): ReadinessDto {
    const result = assessReadiness({
      today: series.today,
      metrics: [
        ...[...series.metrics].map(([key, points]) => ({
          key,
          series: points,
        })),
        ...series.custom.map((custom) => ({
          key: customMetricKey(custom.customMetricId),
          series: custom.series,
          profile: custom.profile,
          unit: custom.unit,
          label: custom.name,
        })),
      ],
      ...extras,
    });
    const startRecent = addDaysToDateKey(series.today, -(RECENT_DAYS - 1));
    const recentOf = (signal: ReadinessSignal): MetricPoint[] => {
      const points =
        signal.customMetricId !== undefined
          ? series.custom.find(
              (custom) => custom.customMetricId === signal.customMetricId,
            )?.series
          : signal.metricType
            ? series.metrics.get(signal.metricType)
            : undefined;
      return (points ?? []).filter((point) => point.day >= startRecent);
    };
    const latestCustom = series.custom
      .flatMap((custom) => custom.series.map((point) => point.day))
      .sort()
      .at(-1);
    const latestDay =
      [series.latestDay, latestCustom].filter(Boolean).sort().at(-1) ?? null;
    return {
      level: result.level,
      signals: result.signals.map((signal) => ({
        ...signal,
        acknowledged: false,
        recent: recentOf(signal),
      })),
      building: result.building,
      latestDay,
      latestSource: latestDay === series.latestDay ? series.latestSource : null,
      hasDevice: series.hasDevice,
      hasHooper: series.metrics.has('HOOPER_INDEX'),
    };
  }
}
