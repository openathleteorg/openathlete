import { z } from 'zod';

import { SportType, TrainingLoadCalculationType } from '@openathlete/database';
import { SPORT_TYPE, metricUnitMap } from '@openathlete/shared';

import {
  addDaysToDateKey,
  startOfZonedDay,
  zonedClock,
} from 'src/common/utils/time-zone';
import { preferredNight } from 'src/modules/core/services/sleep-night.service';

import { ToolError, athleteIdInput, run } from '../context';
import { daysBetween, localDate, localRange } from '../dates';
import { performanceOutput, summarizePerformance } from '../performance';
import { GARMIN_ATTRIBUTION, metricTypeInput } from '../presenters';
import { summarizeTrainingPaces, trainingPacesOutput } from '../training-paces';
import {
  VOLUME_GROUPS,
  VOLUME_PERIODS,
  checkVolumeRange,
  summarizeVolume,
} from '../volume';
import { READ_ONLY, ToolRegistrar, registerTool } from './deps';

const round = (value: number, digits = 0) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

/** UTC midnight of a local date: training load is bucketed in UTC days */
const utcDay = (date: string) => new Date(`${date}T00:00:00Z`);
const dateKey = (instant: Date) => instant.toISOString().slice(0, 10);

const weekSchema = z.object({
  weekStart: z.string().describe('Monday'),
  doneLoad: z.number().describe('Load of the activities done'),
  plannedLoad: z.number().describe('Load of every session planned that week'),
  remainingLoad: z.number().describe('Planned load still to do, from today'),
  fitness: z.number().optional().describe('CTL at the end of the week'),
  fatigue: z.number().optional().describe('ATL at the end of the week'),
  form: z.number().optional().describe('TSB at the end of the week'),
  projected: z
    .boolean()
    .optional()
    .describe('Not over yet: its form assumes the remaining sessions are done'),
  recommendedLoad: z.object({ min: z.number(), max: z.number() }),
});

const capacitiesOutput = z.object({
  athleteId: z.number(),
  verticalSpeedBySlope: z.array(
    z.object({ slopePercent: z.number(), metresPerHour: z.number() }),
  ),
  heartRateByOutput: z.object({
    unit: z.string(),
    bands: z.array(z.object({ output: z.number(), heartRate: z.number() })),
  }),
  drift: z.array(
    z.object({
      kind: z.string(),
      byLength: z.array(
        z.object({
          fromHours: z.number(),
          percent: z.number(),
          outings: z.number(),
        }),
      ),
    }),
  ),
  performance: performanceOutput,
});

const trainingLoadOutput = z.object({
  athleteId: z.number(),
  today: z.string(),
  explanation: z.string(),
  weeks: z.array(weekSchema),
  days: z
    .array(
      z.object({
        date: z.string(),
        load: z.number(),
        fitness: z.number(),
        fatigue: z.number(),
        form: z.number(),
      }),
    )
    .optional(),
});

const metricsOutput = z.object({
  athleteId: z.number(),
  series: z.array(
    z.object({
      type: z.string(),
      unit: z.string(),
      values: z.array(
        z.object({
          date: z.string(),
          value: z.number(),
          notes: z.string().optional(),
          source: z
            .string()
            .optional()
            .describe('Device brand the value comes from, e.g. "Garmin"'),
          attribution: z
            .string()
            .optional()
            .describe(
              "The source's attribution notice, present on Garmin-sourced values",
            ),
        }),
      ),
    }),
  ),
  nights: z
    .array(
      z.object({
        date: z.string().describe('Local day of waking up'),
        bedtime: z.string().describe('Local HH:mm'),
        wakeTime: z.string().describe('Local HH:mm'),
        hrMin: z.number().optional().describe('Lowest heart rate of the night'),
        hrMinTime: z
          .string()
          .optional()
          .describe(
            'Local HH:mm of the lowest heart rate: early in the night (1 to 3 h after bedtime) is a restful night, near waking up a sleep debt',
          ),
        hrAvg: z.number().optional(),
        hrFirstHourAvg: z
          .number()
          .optional()
          .describe(
            'High against the rest of the night: late training, stress, alcohol or a heavy meal',
          ),
        source: z.string(),
      }),
    )
    .optional()
    .describe(
      'Nights recorded with their heart rate curve, given when a sleep metric is asked',
    ),
});

/** HH:mm on the clock of the night's bedtime */
const nightClock = (instant: Date, utcOffsetMinutes: number) =>
  new Date(instant.getTime() + utcOffsetMinutes * 60_000)
    .toISOString()
    .slice(11, 16);

const recordsOutput = z.object({
  athleteId: z.number(),
  sport: z.nativeEnum(SportType).nullable(),
  simulated: z.boolean(),
  sportsWithRecords: z.array(z.string()),
  records: z.array(
    z.object({
      type: z.string(),
      distanceKm: z.number().optional(),
      durationSeconds: z.number().optional(),
      value: z.number(),
      unit: z.string(),
      display: z.string().optional(),
      date: z.string(),
      activityEventId: z.number().optional(),
      activityName: z.string().optional(),
    }),
  ),
  trainingPaces: trainingPacesOutput
    .optional()
    .describe(
      'Running only, when a best from 1500 m to the marathon exists; does not depend on `since`',
    ),
});

// Factories: a schema reused within one output becomes a $ref
const volumeTotals = () => ({
  activities: z.number(),
  hours: z.number(),
  km: z.number(),
  elevationGainM: z.number(),
});

const volumePeriods = () =>
  z
    .array(
      z.object({
        weekStart: z.string().optional().describe('Monday, by week'),
        month: z.string().optional().describe('YYYY-MM, by month'),
        year: z.string().optional().describe('YYYY, by year'),
        from: z
          .string()
          .optional()
          .describe('First day counted in a partial month or year'),
        to: z
          .string()
          .optional()
          .describe('Last day counted in a partial month or year'),
        hours: z.number(),
        activities: z.number(),
        km: z.number().optional().describe('Without a breakdown'),
        elevationGainM: z.number().optional().describe('Without a breakdown'),
        bySport: z
          .array(z.object({ sport: z.string(), ...volumeTotals() }))
          .optional(),
        byEquipment: z
          .array(
            z.object({
              equipmentId: z.number().nullable().describe('Null: no gear set'),
              name: z.string(),
              ...volumeTotals(),
            }),
          )
          .optional(),
      }),
    )
    .optional();

const volumeOutput = z.object({
  athleteId: z.number(),
  weeks: volumePeriods(),
  months: volumePeriods(),
  years: volumePeriods(),
});

function formatSeconds(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = Math.round(seconds % 60);
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours
    ? `${hours}:${pad(minutes)}:${pad(rest)}`
    : `${minutes}:${pad(rest)}`;
}

const customMetricsOutput = z.object({
  athleteId: z.number(),
  measures: z.array(
    z.object({
      name: z.string(),
      unit: z.string(),
      direction: z
        .enum(['UP', 'DOWN', 'NEUTRAL'])
        .describe('Which way is better for the athlete, if any'),
      coach: z.string().describe('Coach who defined the measure'),
      values: z.array(z.object({ date: z.string(), value: z.number() })),
    }),
  ),
});

export const registerLoadTools: ToolRegistrar = (server, ctx, deps) => {
  registerTool(
    server,
    'get_training_load',
    {
      title: 'Training load and form',
      description:
        'Weekly training load (TRIMP), done and planned, with fitness (CTL), fatigue (ATL) and form (TSB) at the end of each week, projected forward over the planned sessions, and the recommended weekly load. Optionally day by day. Use it to set progressive weekly loads and to check the form on race day.',
      inputSchema: {
        athleteId: athleteIdInput,
        from: localDate()
          .optional()
          .describe('First day; default 12 weeks ago'),
        to: localDate().optional().describe('Last day; default 4 weeks ahead'),
        daily: z
          .boolean()
          .default(false)
          .describe('Also the day-by-day values (at most 120 days)'),
      },
      outputSchema: trainingLoadOutput,
      annotations: READ_ONLY,
    },
    ({ athleteId, from, to, daily }) =>
      run(trainingLoadOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const first = from ?? addDaysToDateKey(scope.today, -84);
        const last = to ?? addDaysToDateKey(scope.today, 28);
        const span = daysBetween(first, last) + 1;
        if (span < 1)
          throw new ToolError('The end date is before the start date.');
        if (span > 400) throw new ToolError('At most 400 days at a time.');
        if (daily && span > 120) {
          throw new ToolError(
            'Day by day, at most 120 days: narrow the range.',
          );
        }

        const [weeks, days] = await Promise.all([
          deps.load.getWeeklyTrimpSummary(
            ctx.user,
            utcDay(first),
            utcDay(last),
            scope.athleteId,
          ),
          daily
            ? deps.load.getTrainingLoadHistory(
                ctx.user,
                TrainingLoadCalculationType.TRIMP,
                utcDay(first),
                utcDay(last < scope.today ? last : scope.today),
                scope.athleteId,
              )
            : Promise.resolve(null),
        ]);

        return {
          athleteId: scope.athleteId,
          today: scope.today,
          explanation:
            'Load is TRIMP: heart rate based for activities, estimated from duration and effort for planned sessions. Form (TSB) describes the balance of recent load and fitness, it does not diagnose: below -20 load is well above fitness, -20 to +25 balanced, above +25 well below it. Before a race, about two weeks of taper: volume down 40 to 60%, intensity kept. Raise the load gradually, with a lighter week every 3 or 4 weeks.',
          weeks: weeks.map((week) => ({
            weekStart: dateKey(week.weekStart),
            doneLoad: round(week.actualLoad),
            plannedLoad: round(week.plannedLoad),
            remainingLoad: round(week.estimatedLoad),
            ...(week.ctl !== undefined && { fitness: round(week.ctl, 1) }),
            ...(week.atl !== undefined && { fatigue: round(week.atl, 1) }),
            ...(week.tsb !== undefined && { form: round(week.tsb, 1) }),
            ...(week.formProjected && { projected: true }),
            recommendedLoad: {
              min: round(week.recommendedMin),
              max: round(week.recommendedMax),
            },
          })),
          ...(days && {
            days: days.map((day) => ({
              date: dateKey(day.date),
              load: round(day.load),
              fitness: round(day.ctl, 1),
              fatigue: round(day.atl, 1),
              form: round(day.tsb, 1),
            })),
          }),
        };
      }),
  );

  registerTool(
    server,
    'get_training_volume',
    {
      title: 'Training volume',
      description:
        'Hours, distance, elevation and number of activities per week, month or year between two dates, split by sport, by gear or not at all. Ask for up to a year by week, 5 years by month or 20 years by year. Partial months and years include the first and last dates counted. Use it by week to see how much the athlete really trains before planning more, by month or year to compare seasons, and by gear to see how much a pair of shoes or a bike was used.',
      inputSchema: {
        athleteId: athleteIdInput,
        from: localDate(),
        to: localDate(),
        period: z
          .enum(VOLUME_PERIODS)
          .default('week')
          .describe('Total per week (default), month or year'),
        groupBy: z
          .enum(VOLUME_GROUPS)
          .default('sport')
          .describe(
            'Split each period by sport (default), by gear (shoes, bike), or not at all',
          ),
      },
      outputSchema: volumeOutput,
      annotations: READ_ONLY,
    },
    ({ athleteId, from, to, period, groupBy }) =>
      run(volumeOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const { start, end } = checkVolumeRange(
          from,
          to,
          scope.timeZone,
          period,
        );
        const activities = await deps.prisma.eventActivity.findMany({
          where: {
            event: {
              athleteId: scope.athleteId,
              startDate: { gte: start, lte: end },
            },
          },
          select: {
            sport: true,
            movingTime: true,
            distance: true,
            elevationGain: true,
            event: { select: { startDate: true } },
            ...(groupBy === 'equipment' && {
              equipment: { select: { equipmentId: true, name: true } },
            }),
          },
        });

        return {
          athleteId: scope.athleteId,
          ...summarizeVolume(
            activities.map(({ event, equipment, ...activity }) => ({
              ...activity,
              startDate: event.startDate,
              equipment: equipment ?? null,
            })),
            { from, to, timeZone: scope.timeZone },
            period,
            groupBy,
          ),
        };
      }),
  );

  registerTool(
    server,
    'get_metrics',
    {
      title: 'Metric history',
      description: ctx.healthFree
        ? 'History of body and performance metrics: weight, resting HR, HRV, sleep, VMA, FTP, VO2max... Use it to spot trends such as a rising resting heart rate or falling HRV.'
        : 'History of health and performance metrics: weight, resting HR, HRV, sleep, VMA, FTP, VO2max... Use it to spot trends such as a rising resting heart rate or falling HRV (fatigue, illness).',
      inputSchema: {
        athleteId: athleteIdInput,
        types: z
          .array(metricTypeInput(ctx.healthFree))
          .min(1)
          .max(10)
          .describe(
            'Metrics to read; get_athlete_context lists those recorded',
          ),
        from: localDate().optional().describe('Default: 90 days ago'),
        to: localDate().optional().describe('Default: today'),
      },
      outputSchema: metricsOutput,
      annotations: READ_ONLY,
    },
    ({ athleteId, types, from, to }) =>
      run(metricsOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const { start, end } = localRange(
          from ?? addDaysToDateKey(scope.today, -90),
          to ?? scope.today,
          scope.timeZone,
          3 * 366,
        );
        const values = await deps.prisma.athleteMetric.findMany({
          where: {
            athleteId: scope.athleteId,
            type: { in: types },
            date: { gte: start, lte: end },
          },
          orderBy: { date: 'asc' },
          take: 3000,
        });
        const nights =
          !ctx.healthFree && types.some((type) => type.startsWith('SLEEP_'))
            ? await deps.prisma.sleepNight.findMany({
                where: {
                  athleteId: scope.athleteId,
                  date: { gte: start, lte: end },
                },
                orderBy: { date: 'asc' },
                take: 1200,
              })
            : [];
        const byDay = new Map<string, typeof nights>();
        for (const night of nights) {
          const day = night.date.toISOString().slice(0, 10);
          byDay.set(day, [...(byDay.get(day) ?? []), night]);
        }
        return {
          athleteId: scope.athleteId,
          ...(byDay.size > 0 && {
            nights: [...byDay.entries()].flatMap(([date, sameDay]) => {
              const night = preferredNight(sameDay);
              if (!night) return [];
              const at = (instant: Date) =>
                nightClock(instant, night.utcOffsetMinutes);
              return [
                {
                  date,
                  bedtime: at(night.startAt),
                  wakeTime: at(night.endAt),
                  ...(night.hrMin !== null && { hrMin: night.hrMin }),
                  ...(night.hrMinAt && { hrMinTime: at(night.hrMinAt) }),
                  ...(night.hrAvg !== null && { hrAvg: night.hrAvg }),
                  ...(night.hrFirstHourAvg !== null && {
                    hrFirstHourAvg: night.hrFirstHourAvg,
                  }),
                  source: night.source === 'GARMIN' ? 'Garmin' : night.source,
                },
              ];
            }),
          }),
          series: types.map((type) => ({
            type,
            unit: metricUnitMap[type] ?? '',
            values: values
              .filter((value) => value.type === type)
              .map((value) => ({
                // Stored by date, without a time
                date: value.date.toISOString().slice(0, 10),
                value: value.value,
                // Free text that could carry symptoms
                ...(!ctx.healthFree && value.notes && { notes: value.notes }),
                // Garmin's attribution, which its data keeps through an API
                ...(value.source === 'GARMIN' && {
                  source: 'Garmin',
                  attribution: GARMIN_ATTRIBUTION,
                }),
              })),
          })),
        };
      }),
  );

  registerTool(
    server,
    'get_capacities',
    {
      title: 'What the athlete can do',
      description:
        'Over a period and for one sport, the same figures as the statistics page: median vertical speed by percent of slope, median heart rate by speed or power, how output and heart rate drift by length of outing, and the performance the records point to: critical speed or power, likely race times for the longer distances, and whether the running records agree. Bins need three activities. In drift, DRIFT_GROUND_CONTACT (runs only) is the change in ground contact time: positive means a longer contact late in the run, which is not an improvement, nor proof of fatigue on its own. Use them to set climbing paces, to judge long efforts and to answer what race time is realistic, always as the range given; they describe the athlete and rank nobody.',
      inputSchema: {
        athleteId: athleteIdInput,
        sport: z.nativeEnum(SportType),
        from: localDate().optional().describe('First day; default a year ago'),
        to: localDate().optional().describe('Last day; default today'),
      },
      outputSchema: capacitiesOutput,
      annotations: READ_ONLY,
    },
    ({ athleteId, sport, from, to }) =>
      run(capacitiesOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const yearAgo = addDaysToDateKey(scope.today, -365);
        const first = from ?? yearAgo;
        const last = to ?? scope.today;
        const query = {
          athleteId: scope.athleteId,
          sport: sport as unknown as SPORT_TYPE,
          from: utcDay(first),
          to: utcDay(last),
        };
        const bests = (range: { from?: Date; to?: Date }) =>
          deps.records.getRecords(ctx.user, {
            sport,
            athleteId: scope.athleteId,
            ...range,
          });
        const [terrain, cardiacCost, durability, period, year, allTime] =
          await Promise.all([
            deps.statistics.getTerrain(ctx.user, query),
            deps.statistics.getCardiacCost(ctx.user, query),
            deps.statistics.getDurability(ctx.user, {
              ...query,
              groundContact: true,
            }),
            bests({
              from: startOfZonedDay(first, scope.timeZone),
              // Excluded, unlike the last day asked
              to: startOfZonedDay(addDaysToDateKey(last, 1), scope.timeZone),
            }),
            bests({ from: startOfZonedDay(yearAgo, scope.timeZone) }),
            bests({}),
          ]);
        return {
          athleteId: scope.athleteId,
          verticalSpeedBySlope: terrain.bins.map(({ bin, median }) => ({
            slopePercent: bin,
            metresPerHour: round(median),
          })),
          heartRateByOutput: {
            unit: cardiacCost.unit === 'power' ? 'W' : 'km/h',
            bands: cardiacCost.bins.map(({ bin, median }) => ({
              output: bin,
              heartRate: round(median),
            })),
          },
          drift: durability.series.map(({ kind, classes }) => ({
            kind,
            byLength: classes.map(({ fromHours, median, count }) => ({
              fromHours,
              percent: round(median, 1),
              outings: count,
            })),
          })),
          performance: summarizePerformance(query.sport, scope.timeZone, {
            period,
            year,
            allTime,
          }),
        };
      }),
  );

  registerTool(
    server,
    'get_records',
    {
      title: 'Personal records',
      description:
        'Best efforts of one sport: best times over distances (5 km, 10 km, half marathon...) and best heart rate or power over durations. For running, also the training paces (easy, marathon, threshold, interval, repetition) of the records page: use them rather than deriving paces from the records. Virtual cycling records are kept separate from outdoor records; simulated distance and speed depend on platform physics and route. Request VIRTUAL_RIDE explicitly for them.',
      inputSchema: {
        athleteId: athleteIdInput,
        sport: z
          .nativeEnum(SportType)
          .optional()
          .describe(
            'Default: the non-virtual sport with the most records; request VIRTUAL_RIDE explicitly for simulated records',
          ),
        since: localDate()
          .optional()
          .describe('Only records set since this date'),
      },
      outputSchema: recordsOutput,
      annotations: READ_ONLY,
    },
    ({ athleteId, sport, since }) =>
      run(recordsOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const sports = await deps.records.getRecordSports(
          ctx.user,
          scope.athleteId,
        );
        const chosen =
          sport ??
          sports.find((candidate) => candidate !== SportType.VIRTUAL_RIDE);
        const records = chosen
          ? await deps.records.getRecords(ctx.user, {
              sport: chosen,
              athleteId: scope.athleteId,
              ...(since && { from: utcDay(since) }),
            })
          : [];
        const bests = (from?: Date) =>
          deps.records.getRecords(ctx.user, {
            sport: SportType.RUNNING,
            athleteId: scope.athleteId,
            ...(from && { from }),
          });
        const paces =
          chosen === SportType.RUNNING
            ? summarizeTrainingPaces(
                await Promise.all([
                  bests(utcDay(addDaysToDateKey(scope.today, -365))),
                  since ? bests() : records,
                ]),
                scope.timeZone,
              )
            : null;
        const UNITS: Record<string, string> = {
          SPEED: 's',
          HEARTRATE: 'bpm',
          POWER: 'W',
          CADENCE: 'rpm',
          ELEVATION_GAIN: 'm',
          ELEVATION_LOSS: 'm',
        };
        return {
          athleteId: scope.athleteId,
          sportsWithRecords: sports,
          sport: chosen ?? null,
          simulated: chosen === SportType.VIRTUAL_RIDE,
          records: records
            .sort(
              (a, b) =>
                a.type.localeCompare(b.type) ||
                (a.distance ?? 0) - (b.distance ?? 0) ||
                (a.duration ?? 0) - (b.duration ?? 0),
            )
            .map((record) => ({
              type:
                record.type === 'SPEED'
                  ? 'best_time'
                  : `best_${record.type.toLowerCase()}`,
              ...(record.distance && {
                distanceKm: round(record.distance / 1000, 3),
              }),
              ...(record.duration && { durationSeconds: record.duration }),
              value: round(record.value, 1),
              unit: UNITS[record.type] ?? '',
              ...(record.type === 'SPEED' && {
                display: formatSeconds(record.value),
              }),
              date: zonedClock(new Date(record.date), scope.timeZone).date,
              ...(record.eventId && { activityEventId: record.eventId }),
              ...(record.activityName && { activityName: record.activityName }),
            })),
          ...(paces && { trainingPaces: paces }),
        };
      }),
  );
  // Measures a coach defines (skinfolds, jumps, urine colour...): health
  // data, so out of the ChatGPT profile
  if (ctx.healthFree) return;
  registerTool(
    server,
    'get_custom_metrics',
    {
      title: 'Custom measures',
      description:
        'Measures a coach defined and recorded for the athlete, such as skinfolds, jump height, grip strength or urine colour. A coach reads the measures they defined; the athlete reads those of all their coaches.',
      inputSchema: {
        athleteId: athleteIdInput,
        from: localDate().optional().describe('Default: 90 days ago'),
        to: localDate().optional().describe('Default: today'),
      },
      outputSchema: customMetricsOutput,
      annotations: READ_ONLY,
    },
    ({ athleteId, from, to }) =>
      run(customMetricsOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const range = {
          gte: utcDay(from ?? addDaysToDateKey(scope.today, -90)),
          lte: utcDay(to ?? scope.today),
        };
        const coaches = scope.isSelf
          ? (
              await deps.prisma.coachAthlete.findMany({
                where: { athleteId: scope.athleteId },
                select: { userId: true },
              })
            ).map((link) => link.userId)
          : [ctx.user.userId];
        const measures = await deps.prisma.customMetric.findMany({
          where: {
            coachUserId: { in: coaches },
            archivedAt: null,
            values: { some: { athleteId: scope.athleteId, date: range } },
          },
          include: {
            coach: { select: { firstName: true, lastName: true } },
            values: {
              where: { athleteId: scope.athleteId, date: range },
              orderBy: { date: 'asc' },
              take: 1000,
            },
          },
          orderBy: { createdAt: 'asc' },
        });
        return {
          athleteId: scope.athleteId,
          measures: measures.map((measure) => ({
            name: measure.name,
            unit: measure.unit,
            direction: measure.direction,
            coach:
              `${measure.coach.firstName} ${measure.coach.lastName}`.trim(),
            values: measure.values.map((value) => ({
              date: dateKey(value.date),
              value: value.value,
            })),
          })),
        };
      }),
  );
};
