import { subject } from '@casl/ability';

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  Athlete,
  Event,
  EventActivity,
  Prisma,
  RecordExclusion,
  SportType,
} from '@openathlete/database';
import {
  BestRecordDto,
  CreateRecordExclusionDto,
  FTP_MODEL_DAYS,
  FTP_MODEL_EFFORTS,
  FTP_MODEL_SPORTS,
  GetRecordEffortsQueryDto,
  MAX_FIT_DURATION_SECONDS,
  MIN_FIT_DURATION_SECONDS,
  ModeledMetricsDto,
  PMAX_MAX_DURATION_SECONDS,
  PowerEffort,
  PowerEstimationDto,
  RECORD_TYPE,
  RecordEffortDto,
  RecordExclusionDto,
  RecordHistoryDto,
  RunningEconomyDto,
  YEAR_REVIEW_RECORD_SPORTS,
  YearBestRecordDto,
  YearReviewRecordDto,
  median,
  modelFtp,
  powerEstimation,
  runEnergyPerMetre,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { STREAM_SELECT, readStream } from '../helpers/stored-stream';

interface BestRecordRow {
  record_id: number;
  type: string;
  distance: number | null;
  duration: number | null;
  value: number;
  date: Date;
  event_id: number | null;
  activity_name: string | null;
}

interface EffortRow extends BestRecordRow {
  event_activity_id: number;
  exclusion_id: number | null;
}

// Keeps the records an exclusion does not cover
const notExcluded = Prisma.sql`NOT EXISTS (
  SELECT 1 FROM record_exclusion x
  WHERE x.event_activity_id = r.event_activity_id
    AND (x.type IS NULL OR (x.type = r.type AND (
      (x.distance IS NULL AND x.duration IS NULL)
      OR x.distance = r.distance OR x.duration = r.duration))))`;

// Pace records hold a time: lower is better
const bestFirst = Prisma.sql`CASE WHEN r.type = 'SPEED' THEN r.value ELSE -r.value END`;

const toBestRecord = (row: BestRecordRow): BestRecordDto => ({
  recordId: row.record_id,
  type: row.type as RECORD_TYPE,
  distance: row.distance,
  duration: row.duration,
  value: row.value,
  date: row.date,
  eventId: row.event_id,
  activityName: row.activity_name,
});

const toEffort = (row: EffortRow): RecordEffortDto => ({
  ...toBestRecord(row),
  eventActivityId: row.event_activity_id,
  exclusionId: row.exclusion_id,
});

const toExclusion = (
  exclusion: RecordExclusion & {
    eventActivity: EventActivity & { event: Event };
  },
): RecordExclusionDto => ({
  recordExclusionId: exclusion.recordExclusionId,
  eventActivityId: exclusion.eventActivityId,
  eventId: exclusion.eventActivity.eventId,
  activityName: exclusion.eventActivity.event.name,
  date: exclusion.eventActivity.event.startDate,
  type: exclusion.type as RECORD_TYPE | null,
  distance: exclusion.distance,
  duration: exclusion.duration,
});

/** A best of a period, with the activity it was set in */
export type PeriodBest = YearReviewRecordDto & { eventId: number | null };

/**
 * For each pace (runs, swims) and power (rides) record kind set between
 * `from` and `to`: the best of the period, its date and activity, and the
 * best before it, null when the period holds the first one. No access
 * check: for the athlete's own emails, and behind `getPeriodBests`.
 */
export async function periodBests(
  prisma: PrismaService,
  athleteId: number,
  from: Date,
  to: Date,
): Promise<PeriodBest[]> {
  const family = Prisma.sql`CASE
    WHEN a.sport::text IN (${Prisma.join([...YEAR_REVIEW_RECORD_SPORTS.RUN])}) THEN 'RUN'
    WHEN a.sport::text IN (${Prisma.join([...YEAR_REVIEW_RECORD_SPORTS.RIDE])}) THEN 'RIDE'
    WHEN a.sport::text IN (${Prisma.join([...YEAR_REVIEW_RECORD_SPORTS.SWIM])}) THEN 'SWIM'
  END`;
  const rows = await prisma.$queryRaw<
    {
      family: YearReviewRecordDto['family'];
      type: YearReviewRecordDto['type'];
      distance: number | null;
      duration: number | null;
      value: number;
      previous: number | null;
      date: Date;
      event_id: number | null;
    }[]
  >`
    WITH efforts AS (
      SELECT ${family} AS family, r.type::text AS type, r.distance,
        r.duration, r.value, r.date, a.event_id, ${bestFirst} AS rank
      FROM record r
      JOIN event_activity a ON a.event_activity_id = r.event_activity_id
      WHERE r.athlete_id = ${athleteId}
        AND r.date < ${to}
        -- On the sports, not the family: PostgreSQL cannot estimate the
        -- CASE, expected one row and checked every exclusion per record
        AND ((r.type = 'SPEED' AND a.sport::text IN (${Prisma.join([...YEAR_REVIEW_RECORD_SPORTS.RUN, ...YEAR_REVIEW_RECORD_SPORTS.SWIM])}))
          OR (r.type = 'POWER' AND a.sport::text IN (${Prisma.join([...YEAR_REVIEW_RECORD_SPORTS.RIDE])})))
        AND ${notExcluded}
    )
    SELECT family, type, distance, duration,
      (array_agg(value ORDER BY rank) FILTER (WHERE date >= ${from}))[1] AS value,
      (array_agg(date ORDER BY rank) FILTER (WHERE date >= ${from}))[1] AS date,
      (array_agg(event_id ORDER BY rank) FILTER (WHERE date >= ${from}))[1] AS event_id,
      (array_agg(value ORDER BY rank) FILTER (WHERE date < ${from}))[1] AS previous
    FROM efforts
    GROUP BY family, type, distance, duration
    HAVING bool_or(date >= ${from})`;
  return rows.map(({ event_id, ...row }) => ({ ...row, eventId: event_id }));
}

/**
 * Whether a best of a period beats what stood before it, by a second or a
 * watt as they are shown: a first is not a record, nor 48:25 after 48:25
 */
export function beatsPrevious(
  best: Pick<PeriodBest, 'type' | 'value' | 'previous'>,
): boolean {
  if (best.previous === null) return false;
  const [value, previous] = [Math.round(best.value), Math.round(best.previous)];
  return best.type === 'SPEED' ? value < previous : value > previous;
}

/** Flat runs the running economy is read from: 3 km or more, 1 % climbing */
const RUNNING_ECONOMY_MIN_DISTANCE = 3000;
const RUNNING_ECONOMY_MAX_CLIMB = 0.01;
/**
 * Enough runs for a median, without decompressing a whole season: the most
 * recent flat runs are read, and the first 12 with power count
 */
const RUNNING_ECONOMY_CANDIDATES = 20;
const RUNNING_ECONOMY_MAX_RUNS = 12;

@Injectable()
export class RecordService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
  ) {}

  /** The athlete whose records the user asked for, once allowed to read them. */
  private async targetAthleteId(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
  ): Promise<number> {
    if (!athleteId) {
      if (!user.athlete?.athleteId) {
        throw new NotFoundException('Athlete not found');
      }
      return user.athlete.athleteId;
    }

    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId },
    });
    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }
    const ability = await this.abilities.getFor({ user });
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }
    return athleteId;
  }

  /**
   * Sports with records, the most frequent first: a records curve only
   * makes sense for one sport.
   */
  async getRecordSports(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
  ): Promise<SportType[]> {
    const targetAthleteId = await this.targetAthleteId(user, athleteId);
    const rows = await this.prisma.$queryRaw<{ sport: SportType }[]>`
      SELECT a.sport FROM record r
      JOIN event_activity a ON a.event_activity_id = r.event_activity_id
      WHERE r.athlete_id = ${targetAthleteId}
      GROUP BY a.sport
      ORDER BY count(DISTINCT a.event_activity_id) DESC, a.sport`;
    return rows.map((row) => row.sport);
  }

  /**
   * Best record at each distance or duration, for one sport, among the
   * activities between `from` (included) and `to` (excluded).
   */
  async getRecords(
    user: AuthUser,
    {
      sport,
      athleteId,
      from,
      to,
    }: {
      sport?: SportType;
      athleteId?: Athlete['athleteId'];
      from?: Date;
      to?: Date;
    },
  ): Promise<BestRecordDto[]> {
    const targetAthleteId = await this.targetAthleteId(user, athleteId);

    // Simulated records require their own sport filter; an unfiltered query
    // must not replace an outdoor best with a virtual result.
    // Keeps the best of each record kind
    const rows = await this.prisma.$queryRaw<BestRecordRow[]>`
      SELECT DISTINCT ON (r.type, r.distance, r.duration)
        r.record_id, r.type, r.distance, r.duration, r.value, r.date,
        a.event_id, e.name AS activity_name
      FROM record r
      LEFT JOIN event_activity a
        ON a.event_activity_id = r.event_activity_id
      LEFT JOIN event e ON e.event_id = a.event_id
      WHERE r.athlete_id = ${targetAthleteId}
        AND ${notExcluded}
        ${sport ? Prisma.sql`AND a.sport = ${sport}::sport_type` : Prisma.sql`AND a.sport IS DISTINCT FROM 'VIRTUAL_RIDE'::sport_type`}
        ${from ? Prisma.sql`AND r.date >= ${from}` : Prisma.empty}
        ${to ? Prisma.sql`AND r.date < ${to}` : Prisma.empty}
      ORDER BY r.type, r.distance, r.duration, ${bestFirst}`;

    return rows.map(toBestRecord);
  }

  /** The bests of a period for an athlete the user may read (periodBests) */
  async getPeriodBests(
    user: AuthUser,
    athleteId: Athlete['athleteId'],
    from: Date,
    to: Date,
  ): Promise<YearReviewRecordDto[]> {
    const targetAthleteId = await this.targetAthleteId(user, athleteId);
    const bests = await periodBests(this.prisma, targetAthleteId, from, to);
    return bests.map(({ eventId: _eventId, ...best }) => best);
  }

  /**
   * FTP for running and cycling, modelled from the best 20-minute and
   * hour power of the last days. Records an athlete excluded do not count.
   */
  async getModeledMetrics(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
    now = new Date(),
  ): Promise<ModeledMetricsDto> {
    const targetAthleteId = await this.targetAthleteId(user, athleteId);
    const from = new Date(now);
    from.setUTCHours(0, 0, 0, 0);
    from.setUTCDate(from.getUTCDate() - FTP_MODEL_DAYS);

    const efforts = async (
      sports: readonly string[],
    ): Promise<PowerEffort[]> => {
      const rows = await this.prisma.$queryRaw<BestRecordRow[]>`
        SELECT DISTINCT ON (r.duration)
          r.record_id, r.type, r.distance, r.duration, r.value, r.date,
          a.event_id, e.name AS activity_name
        FROM record r
        JOIN event_activity a ON a.event_activity_id = r.event_activity_id
        LEFT JOIN event e ON e.event_id = a.event_id
        WHERE r.athlete_id = ${targetAthleteId}
          AND r.type = 'POWER'
          AND r.duration IN (${Prisma.join(FTP_MODEL_EFFORTS.map((e) => e.duration))})
          AND a.sport::text IN (${Prisma.join([...sports])})
          AND r.date >= ${from}
          AND ${notExcluded}
        ORDER BY r.duration, r.value DESC`;
      return rows.map((row) => ({
        duration: row.duration ?? 0,
        value: row.value,
        date: row.date,
        eventId: row.event_id,
        activityName: row.activity_name,
      }));
    };

    const [running, cycling] = await Promise.all([
      efforts(FTP_MODEL_SPORTS.running),
      efforts(FTP_MODEL_SPORTS.cycling),
    ]);
    return {
      from,
      days: FTP_MODEL_DAYS,
      ftpRunning: modelFtp(running),
      ftpCycling: modelFtp(cycling),
    };
  }

  /**
   * CP / W' / Pmax estimated from the cycling power bests of the last days,
   * a proposal the athlete confirms and enters — never saved by this call.
   * CP/W' from a Monod-Scherrer fit on the 5-30 min bests (the window that
   * matches both a 20 min best and race W' use); Pmax the best effort of
   * 60 s or less. Null values when the records say too little.
   */
  async getPowerEstimation(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
    now = new Date(),
  ): Promise<PowerEstimationDto> {
    const targetAthleteId = await this.targetAthleteId(user, athleteId);
    const from = new Date(now);
    from.setUTCHours(0, 0, 0, 0);
    from.setUTCDate(from.getUTCDate() - FTP_MODEL_DAYS);

    // Best power of each duration, cycling modalities, exclusions set aside.
    const rows = await this.prisma.$queryRaw<BestRecordRow[]>`
      SELECT DISTINCT ON (r.duration)
        r.record_id, r.type, r.distance, r.duration, r.value, r.date,
        a.event_id, e.name AS activity_name
      FROM record r
      JOIN event_activity a ON a.event_activity_id = r.event_activity_id
      LEFT JOIN event e ON e.event_id = a.event_id
      WHERE r.athlete_id = ${targetAthleteId}
        AND r.type = 'POWER'
        AND a.sport::text IN (${Prisma.join([...FTP_MODEL_SPORTS.cycling])})
        AND r.date >= ${from}
        AND ${notExcluded}
      ORDER BY r.duration, r.value DESC`;
    const estimation = powerEstimation(rows.map(toBestRecord));
    const round1 = (value: number): number => Math.round(value * 10) / 10;
    const pmax = estimation?.pmax ?? null;
    // Review #378: the efforts behind each suggested value — the bests the
    // CP/W' joint fit used (5-30 min window) and the short bests (≤ 60 s) the
    // Pmax was read from, each with its date and activity. Empty without a
    // suggestion.
    const toSource = (row: BestRecordRow) => ({
      duration: row.duration as number,
      power: round1(row.value),
      date: row.date,
      activityName: row.activity_name,
    });
    const byDuration = (a: BestRecordRow, b: BestRecordRow): number =>
      (a.duration as number) - (b.duration as number);
    const fitSources = rows
      .filter(
        (r) =>
          r.duration != null &&
          r.duration >= MIN_FIT_DURATION_SECONDS &&
          r.duration <= MAX_FIT_DURATION_SECONDS,
      )
      .sort(byDuration)
      .map(toSource);
    const pmaxSources = rows
      .filter(
        (r) => r.duration != null && r.duration <= PMAX_MAX_DURATION_SECONDS,
      )
      .sort(byDuration)
      .map(toSource);
    return {
      from,
      days: FTP_MODEL_DAYS,
      critical: estimation === null ? null : round1(estimation.critical),
      // W' is modelled in joules; the metric and the chart read kilojoules.
      reserve: estimation === null ? null : round1(estimation.reserve / 1000),
      pmax: pmax === null ? null : round1(pmax),
      criticalMargin:
        estimation === null ? null : round1(estimation.criticalMargin),
      reserveMargin:
        estimation === null ? null : round1(estimation.reserveMargin / 1000),
      efforts: estimation?.efforts.length ?? 0,
      sources:
        estimation === null
          ? { critical: [], reserve: [], pmax: [] }
          : {
              critical: fitSources,
              // CP and W' come from the same joint 2P fit — same efforts.
              reserve: fitSources,
              pmax: pmaxSources,
            },
    };
  }

  /**
   * Joules per metre on the flat runs of the last days (at most 1% climbing,
   * 3 km or more, the 12 most recent with power among the 20 most recent),
   * the median of the runs:
   * watts per m/s, which turns a power into a pace. Null without three such
   * runs.
   */
  async getRunningEconomy(
    user: AuthUser,
    athleteId?: Athlete['athleteId'],
    now = new Date(),
  ): Promise<RunningEconomyDto | null> {
    const targetAthleteId = await this.targetAthleteId(user, athleteId);
    const from = new Date(now);
    from.setUTCHours(0, 0, 0, 0);
    from.setUTCDate(from.getUTCDate() - FTP_MODEL_DAYS);

    // Flat runs chosen in SQL, the most recent first: only their streams are
    // read and decompressed. Whether a run has power is read from its stream,
    // as providers often leave average_watts empty (Suunto does)
    const candidates = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT a.event_activity_id AS id
      FROM event_activity a
      JOIN event e ON e.event_id = a.event_id
      WHERE e.athlete_id = ${targetAthleteId}
        AND e.start_date >= ${from}
        AND a.sport::text IN (${Prisma.join([...FTP_MODEL_SPORTS.running])})
        AND a.distance >= ${RUNNING_ECONOMY_MIN_DISTANCE}
        AND a.elevation_gain <= a.distance * ${RUNNING_ECONOMY_MAX_CLIMB}
        AND (a.stream IS NOT NULL OR EXISTS (
          SELECT 1 FROM activity_stream s
          WHERE s.event_activity_id = a.event_activity_id))
      ORDER BY e.start_date DESC
      LIMIT ${RUNNING_ECONOMY_CANDIDATES}`;
    const order = new Map(candidates.map((run, index) => [run.id, index]));
    const runs = candidates.length
      ? (
          await this.prisma.eventActivity.findMany({
            where: { eventActivityId: { in: [...order.keys()] } },
            select: { eventActivityId: true, ...STREAM_SELECT },
          })
        ).sort(
          (a, b) =>
            order.get(a.eventActivityId)! - order.get(b.eventActivityId)!,
        )
      : [];
    const streams = await Promise.all(runs.map(readStream));
    const values = streams
      .map((stream) => stream && runEnergyPerMetre(stream))
      .filter((value): value is number => value !== null)
      .slice(0, RUNNING_ECONOMY_MAX_RUNS);
    const value = values.length >= 3 ? median(values) : null;
    return value === null
      ? null
      : {
          value: Math.round(value * 10) / 10,
          activities: values.length,
          from,
          days: FTP_MODEL_DAYS,
        };
  }

  /** What the records page reads for a sport, in one round trip. */
  async getHistory(
    user: AuthUser,
    {
      sport,
      athleteId,
    }: { sport: SportType; athleteId?: Athlete['athleteId'] },
  ): Promise<RecordHistoryDto> {
    const targetAthleteId = await this.targetAthleteId(user, athleteId);

    const [years, podium] = await Promise.all([
      this.prisma.$queryRaw<(BestRecordRow & { year: number })[]>`
        SELECT DISTINCT ON (year, r.type, r.distance, r.duration)
          EXTRACT(YEAR FROM r.date)::int AS year,
          r.record_id, r.type, r.distance, r.duration, r.value, r.date,
          a.event_id, e.name AS activity_name
        FROM record r
        JOIN event_activity a ON a.event_activity_id = r.event_activity_id
        LEFT JOIN event e ON e.event_id = a.event_id
        WHERE r.athlete_id = ${targetAthleteId}
          AND a.sport = ${sport}::sport_type
          AND ${notExcluded}
        ORDER BY year, r.type, r.distance, r.duration, ${bestFirst}`,
      this.prisma.$queryRaw<EffortRow[]>`
        SELECT * FROM (
          SELECT
            r.record_id, r.type, r.distance, r.duration, r.value, r.date,
            a.event_id, e.name AS activity_name, r.event_activity_id,
            NULL::int AS exclusion_id,
            row_number() OVER (
              PARTITION BY r.type, r.distance, r.duration ORDER BY ${bestFirst}
            ) AS place
          FROM record r
          JOIN event_activity a ON a.event_activity_id = r.event_activity_id
          LEFT JOIN event e ON e.event_id = a.event_id
          WHERE r.athlete_id = ${targetAthleteId}
            AND a.sport = ${sport}::sport_type
            AND ${notExcluded}
        ) ranked
        WHERE place <= 2
        ORDER BY type, distance, duration, place`,
    ]);

    return {
      years: years.map((row): YearBestRecordDto => ({
        ...toBestRecord(row),
        year: row.year,
      })),
      podium: podium.map(toEffort),
    };
  }

  /**
   * Every activity's effort at one distance or duration, the best first,
   * excluded ones included so that they can be restored.
   */
  async getEfforts(
    user: AuthUser,
    { sport, athleteId, type, distance, duration }: GetRecordEffortsQueryDto,
  ): Promise<RecordEffortDto[]> {
    const targetAthleteId = await this.targetAthleteId(user, athleteId);
    const rows = await this.prisma.$queryRaw<EffortRow[]>`
      SELECT
        r.record_id, r.type, r.distance, r.duration, r.value, r.date,
        a.event_id, e.name AS activity_name, r.event_activity_id,
        (
          SELECT min(x.record_exclusion_id) FROM record_exclusion x
          WHERE x.event_activity_id = r.event_activity_id
            AND (x.type IS NULL OR (x.type = r.type AND (
              (x.distance IS NULL AND x.duration IS NULL)
              OR x.distance = r.distance OR x.duration = r.duration)))
        ) AS exclusion_id
      FROM record r
      JOIN event_activity a ON a.event_activity_id = r.event_activity_id
      LEFT JOIN event e ON e.event_id = a.event_id
      WHERE r.athlete_id = ${targetAthleteId}
        AND a.sport = ${sport}::sport_type
        AND r.type = ${type}::record_type
        ${distance === undefined ? Prisma.empty : Prisma.sql`AND r.distance = ${distance}`}
        ${duration === undefined ? Prisma.empty : Prisma.sql`AND r.duration = ${duration}`}
      ORDER BY ${bestFirst}`;
    return rows.map(toEffort);
  }

  /** The athlete's exclusions for a sport, the latest first. */
  async getExclusions(
    user: AuthUser,
    {
      sport,
      athleteId,
    }: { sport: SportType; athleteId?: Athlete['athleteId'] },
  ): Promise<RecordExclusionDto[]> {
    const targetAthleteId = await this.targetAthleteId(user, athleteId);
    const exclusions = await this.prisma.recordExclusion.findMany({
      where: {
        eventActivity: { sport, event: { athleteId: targetAthleteId } },
      },
      include: { eventActivity: { include: { event: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return exclusions.map(toExclusion);
  }

  /** Sets an effort aside. Excluding the same one twice changes nothing. */
  async createExclusion(
    user: AuthUser,
    { eventActivityId, type, distance, duration }: CreateRecordExclusionDto,
  ): Promise<RecordExclusionDto> {
    const activity = await this.prisma.eventActivity.findUnique({
      where: { eventActivityId },
      include: { event: true },
    });
    if (!activity) throw new NotFoundException('Activity not found');
    await this.assertCanEdit(user, activity.event);

    const scope = {
      eventActivityId,
      type: type ?? null,
      distance: distance ?? null,
      duration: duration ?? null,
    };
    const include = { eventActivity: { include: { event: true } } };
    const existing = await this.prisma.recordExclusion.findFirst({
      where: scope,
      include,
    });
    const exclusion =
      existing ??
      (await this.prisma.recordExclusion.create({ data: scope, include }));
    return toExclusion(exclusion);
  }

  /** Gives an excluded effort back to the records. */
  async deleteExclusion(
    user: AuthUser,
    recordExclusionId: number,
  ): Promise<void> {
    const exclusion = await this.prisma.recordExclusion.findUnique({
      where: { recordExclusionId },
      include: { eventActivity: { include: { event: true } } },
    });
    if (!exclusion) throw new NotFoundException('Exclusion not found');
    await this.assertCanEdit(user, exclusion.eventActivity.event);
    await this.prisma.recordExclusion.delete({ where: { recordExclusionId } });
  }

  private async assertCanEdit(user: AuthUser, event: Event): Promise<void> {
    const ability = await this.abilities.getFor({ user });
    if (!ability.can('update', subject('Event', event))) {
      throw new ForbiddenException('Not allowed to edit these records');
    }
  }
}
