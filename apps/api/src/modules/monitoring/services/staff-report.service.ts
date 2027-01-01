import { BadRequestException, Injectable } from '@nestjs/common';

import {
  METRIC_TYPE,
  ReadinessDto,
  StaffReportAthleteDto,
  StaffReportCountsDto,
  StaffReportDto,
  StaffReportGroupDto,
  StaffReportMoveDto,
  computeBaseline,
  isoWeekOf,
  isoWeekStart,
  painOutOf10,
} from '@openathlete/shared';

import { REAL_ATHLETE_LINK } from 'src/common/utils/demo-athlete';
import {
  addDaysToDateKey as addDays,
  startOfZonedDay,
  validTimeZone,
  zonedClock,
} from 'src/common/utils/time-zone';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { MonitoringEpisodeService } from './monitoring-episode.service';
import { MonitoringService } from './monitoring.service';

const DAY = 24 * 3_600_000;
/** A week's load this far above the usual one is worth a look */
const LOAD_RISE_RATIO = 0.3;
/** ...and by at least this much TRIMP, so small loads don't flag */
const LOAD_RISE_MIN = 50;
/** A change of weight worth telling over a week */
const WEIGHT_CHANGE = 0.02;
/** Days with a norm the HRV needs to call a whole week low */
const HRV_LOW_MIN_DAYS = 4;
/** The last weight before the week counts if this recent */
const WEIGHT_BEFORE_DAYS = 14;

const LEVEL_RANK: Record<ReadinessDto['level'], number> = {
  alert: 0,
  watch: 1,
  ok: 2,
  unknown: 3,
};

/** Rise of a week's load on the usual week, when sharp enough to flag */
export function sharpLoadRise(load: number, usual: number): number | null {
  if (usual <= 0) return null;
  const rise = load / usual - 1;
  return rise >= LOAD_RISE_RATIO && load - usual >= LOAD_RISE_MIN ? rise : null;
}

export interface TrainingSignals {
  missed: number;
  loadRise: number | null;
  answers: number;
}

const emptyCounts = (): StaffReportCountsDto => ({
  alert: 0,
  watch: 0,
  ok: 0,
  unknown: 0,
});

/**
 * The staff's Monday point on the group: today's state of each athlete
 * against their norm, what moved in the week, and the training signals.
 * One source for the coach's weekly email and the printable report.
 */
@Injectable()
export class StaffReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly monitoring: MonitoringService,
    private readonly episodes: MonitoringEpisodeService,
  ) {}

  /** The week's report; `week` defaults to the last finished one */
  async build(
    coachUserId: number,
    week: string | undefined,
    now: Date,
  ): Promise<StaffReportDto> {
    const coach = await this.prisma.user.findUniqueOrThrow({
      where: { userId: coachUserId },
      select: {
        timeZone: true,
        coachDashboard: true,
        coachAthletes: {
          where: REAL_ATHLETE_LINK,
          select: {
            athlete: {
              select: {
                athleteId: true,
                user: {
                  select: { firstName: true, lastName: true, timeZone: true },
                },
              },
            },
          },
        },
      },
    });
    const timeZone = validTimeZone(coach.timeZone);
    const today = zonedClock(now, timeZone).date;
    const resolved = week ?? isoWeekOf(addDays(today, -7));
    const monday = isoWeekStart(resolved);
    if (!monday) throw new BadRequestException('Invalid week');
    const sunday = addDays(monday, 6);
    const range = {
      from: startOfZonedDay(monday, timeZone),
      to: startOfZonedDay(addDays(monday, 7), timeZone),
    };
    // The state at the end of the week, or now in the week going on
    const asOfInstant = new Date(
      Math.min(now.getTime(), range.to.getTime() - 1),
    );
    const asOf = sunday < today ? sunday : today;

    // Club and personal links can both tie the coach to an athlete
    const athletes = [
      ...new Map(
        coach.coachAthletes.map(({ athlete }) => [athlete.athleteId, athlete]),
      ).values(),
    ];
    const athleteIds = athletes.map((athlete) => athlete.athleteId);

    const [series, open, training, moves, groups] = await Promise.all([
      this.monitoring.loadSeries(
        athletes.map((athlete) => ({
          athleteId: athlete.athleteId,
          timeZone: athlete.user.timeZone,
        })),
        asOfInstant,
        coachUserId,
      ),
      this.episodes.openEpisodes(coachUserId, athleteIds),
      this.trainingSignals(coachUserId, athleteIds, range),
      this.moves(coachUserId, athleteIds, monday, range),
      this.groups(coachUserId, athleteIds),
    ]);

    const rows: StaffReportAthleteDto[] = athletes.map((athlete) => {
      const athleteSeries = series.get(athlete.athleteId)!;
      const { readiness } = this.episodes.applyToReadiness(
        this.monitoring.assess(athleteSeries),
        open.get(athlete.athleteId),
        coach.coachDashboard,
      );
      const athleteMoves = moves.get(athlete.athleteId) ?? [];
      const hrv = athleteSeries.metrics.get(METRIC_TYPE.HRV_LAST_NIGHT_AVG);
      if (hrv && hrvLowAllWeek(hrv, monday, asOf)) {
        athleteMoves.unshift({ kind: 'hrv_low' });
      }
      return {
        athleteId: athlete.athleteId,
        firstName: athlete.user.firstName,
        lastName: athlete.user.lastName,
        level: readiness.level,
        reasons: readiness.signals
          .filter((signal) => signal.level !== 'usual' && !signal.acknowledged)
          .sort((a, b) =>
            a.level === b.level ? 0 : a.level === 'alert' ? -1 : 1,
          )
          // The mini chart is the app's: the report tells, it doesn't plot
          .map((signal) => ({ ...signal, recent: [] })),
        moves: athleteMoves,
        ...training.get(athlete.athleteId)!,
      };
    });
    rows.sort(
      (a, b) =>
        LEVEL_RANK[a.level] - LEVEL_RANK[b.level] ||
        b.reasons.length - a.reasons.length ||
        b.moves.length - a.moves.length ||
        nameOf(a).localeCompare(nameOf(b)),
    );

    const countsOf = (ids: Set<number>) => {
      const counts = emptyCounts();
      for (const row of rows) if (ids.has(row.athleteId)) counts[row.level]++;
      return counts;
    };
    const orderedIds = (ids: Set<number>) =>
      rows.filter((row) => ids.has(row.athleteId)).map((row) => row.athleteId);
    const grouped = new Set(groups.flatMap((group) => group.athleteIds));
    const groupRows: StaffReportGroupDto[] = groups.map((group) => {
      const ids = new Set(group.athleteIds);
      return {
        athleteGroupId: group.athleteGroupId,
        name: group.name,
        counts: countsOf(ids),
        athleteIds: orderedIds(ids),
      };
    });
    const ungrouped = new Set(athleteIds.filter((id) => !grouped.has(id)));
    if (groupRows.length && ungrouped.size) {
      groupRows.push({
        athleteGroupId: null,
        name: null,
        counts: countsOf(ungrouped),
        athleteIds: orderedIds(ungrouped),
      });
    }

    const shown = rows
      .filter(
        (row) =>
          row.reasons.length > 0 ||
          row.moves.length > 0 ||
          row.loadRise !== null,
      )
      .map((row) => row.athleteId);
    const garmin =
      shown.length > 0 &&
      (await this.prisma.athlete.count({
        where: {
          athleteId: { in: shown },
          OR: [
            { events: { some: { activity: { provider: 'GARMIN' } } } },
            { metrics: { some: { source: 'GARMIN' } } },
          ],
        },
      })) > 0;

    return {
      week: resolved,
      from: monday,
      to: sunday,
      asOf,
      counts: countsOf(new Set(athleteIds)),
      athletes: rows,
      groups: groupRows,
      garmin,
    };
  }

  /** Per athlete: sessions missed, sharp rise of load, answers to the coach */
  async trainingSignals(
    coachUserId: number,
    athleteIds: number[],
    past: { from: Date; to: Date },
  ): Promise<Map<number, TrainingSignals>> {
    const athleteId = { in: athleteIds };
    // The four weeks before the past one, as the baseline of its load
    const baselineFrom = new Date(past.from.getTime() - 28 * DAY);
    const trimpBetween = async (from: Date, to: Date) => {
      const entries = await this.prisma.trainingLoadEntry.findMany({
        where: {
          calculation: { type: 'TRIMP' },
          activity: { event: { athleteId, startDate: { gte: from, lt: to } } },
        },
        select: {
          value: true,
          activity: { select: { event: { select: { athleteId: true } } } },
        },
      });
      const byAthlete = new Map<number, number>();
      for (const entry of entries) {
        const id = entry.activity.event.athleteId;
        if (id !== null)
          byAthlete.set(id, (byAthlete.get(id) ?? 0) + entry.value);
      }
      return byAthlete;
    };
    const [missed, week, baseline, answers] = await Promise.all([
      this.prisma.event.groupBy({
        by: ['athleteId'],
        where: {
          athleteId,
          type: 'TRAINING',
          startDate: { gte: past.from, lt: past.to },
          training: { relatedActivityId: null, doneAt: null },
        },
        _count: { _all: true },
      }),
      trimpBetween(past.from, past.to),
      trimpBetween(baselineFrom, past.from),
      this.prisma.event.groupBy({
        by: ['athleteId'],
        where: {
          athleteId,
          questionnaire: {
            questionnaire: { coachUserId },
            answeredAt: { gte: past.from, lt: past.to },
          },
        },
        _count: { _all: true },
      }),
    ]);
    return new Map(
      athleteIds.map((id) => {
        const load = week.get(id) ?? 0;
        const usual = (baseline.get(id) ?? 0) / 4;
        return [
          id,
          {
            missed:
              missed.find((row) => row.athleteId === id)?._count._all ?? 0,
            loadRise: sharpLoadRise(load, usual),
            answers:
              answers.find((row) => row.athleteId === id)?._count._all ?? 0,
          },
        ];
      }),
    );
  }

  /** Weight, pain and questionnaires: what changed in the week */
  private async moves(
    coachUserId: number,
    athleteIds: number[],
    monday: string,
    range: { from: Date; to: Date },
  ): Promise<Map<number, StaffReportMoveDto[]>> {
    const result = new Map<number, StaffReportMoveDto[]>();
    const push = (athleteId: number, move: StaffReportMoveDto) =>
      result.set(athleteId, [...(result.get(athleteId) ?? []), move]);
    const nextMonday = addDays(monday, 7);
    const [weights, pains, questionnaires] = await Promise.all([
      this.prisma.athleteMetric.findMany({
        where: {
          athleteId: { in: athleteIds },
          type: METRIC_TYPE.WEIGHT,
          date: {
            gte: new Date(`${addDays(monday, -WEIGHT_BEFORE_DAYS)}T00:00:00Z`),
            lt: new Date(`${nextMonday}T00:00:00Z`),
          },
        },
        orderBy: { date: 'asc' },
        select: { athleteId: true, date: true, value: true },
      }),
      this.prisma.athleteInjury.findMany({
        where: {
          athleteId: { in: athleteIds },
          updatedAt: { gte: range.from, lt: range.to },
        },
        orderBy: { painScore: 'desc' },
        select: { athleteId: true, location: true, painScore: true },
      }),
      this.prisma.event.findMany({
        where: {
          athleteId: { in: athleteIds },
          startDate: { gte: range.from, lt: range.to },
          questionnaire: { questionnaire: { coachUserId } },
        },
        select: {
          athleteId: true,
          questionnaire: { select: { answeredAt: true } },
        },
      }),
    ]);

    for (const athleteId of athleteIds) {
      const own = weights.filter((row) => row.athleteId === athleteId);
      const mondayDate = new Date(`${monday}T00:00:00Z`);
      const inWeek = own.filter((row) => row.date >= mondayDate);
      const before = own.filter((row) => row.date < mondayDate).at(-1);
      const start = before ?? (inWeek.length > 1 ? inWeek[0] : undefined);
      const end = inWeek.at(-1);
      if (start && end && start.value > 0) {
        const change = end.value / start.value - 1;
        if (Math.abs(change) >= WEIGHT_CHANGE) {
          push(athleteId, {
            kind: 'weight',
            change,
            from: start.value,
            to: end.value,
          });
        }
      }
    }
    // The worst pain of each athlete, once
    const pained = new Set<number>();
    for (const pain of pains) {
      if (pained.has(pain.athleteId)) continue;
      pained.add(pain.athleteId);
      push(pain.athleteId, {
        kind: 'pain',
        location: pain.location,
        painScore: painOutOf10(pain.painScore),
      });
    }
    for (const athleteId of athleteIds) {
      const own = questionnaires.filter((row) => row.athleteId === athleteId);
      const answered = own.filter(
        (row) => row.questionnaire?.answeredAt,
      ).length;
      if (own.length > 0 && answered / own.length < 0.5) {
        push(athleteId, {
          kind: 'questionnaires',
          answered,
          total: own.length,
        });
      }
    }
    return result;
  }

  /** The coach's own groups and those they staff, with coached members */
  private async groups(coachUserId: number, athleteIds: number[]) {
    const groups = await this.prisma.athleteGroup.findMany({
      where: {
        OR: [
          { ownerUserId: coachUserId },
          { staff: { some: { userId: coachUserId } } },
        ],
        members: { some: { athleteId: { in: athleteIds } } },
      },
      orderBy: { name: 'asc' },
      select: {
        athleteGroupId: true,
        name: true,
        members: {
          where: { athleteId: { in: athleteIds } },
          select: { athleteId: true },
        },
      },
    });
    return groups.map((group) => ({
      athleteGroupId: group.athleteGroupId,
      name: group.name,
      athleteIds: group.members.map((member) => member.athleteId),
    }));
  }
}

const nameOf = (row: StaffReportAthleteDto) =>
  [row.firstName, row.lastName].filter(Boolean).join(' ');

/** Under the HRV norm on every day of the week that has one */
export function hrvLowAllWeek(
  series: { day: string; value: number }[],
  monday: string,
  asOf: string,
): boolean {
  let days = 0;
  for (let day = monday; day <= asOf; day = addDays(day, 1)) {
    const result = computeBaseline(METRIC_TYPE.HRV_LAST_NIGHT_AVG, series, day);
    if (result.status !== 'ready') continue;
    if (result.current >= result.low) return false;
    days++;
  }
  return days >= HRV_LOW_MIN_DAYS;
}
