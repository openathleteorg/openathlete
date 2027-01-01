import { z } from 'zod';

import { MetricType, SportType, TrainingZoneType } from '@openathlete/database';
import {
  CYCLE_COLOR_NAMES,
  CYCLE_COLOR_PALETTE,
  CYCLE_KIND,
  DEFAULT_HEART_RATE_PERCENTAGES,
  METRIC_TYPE,
  SPORT_TYPE,
  TRAINING_ZONE_TYPE,
  isValidMaxHeartRate,
  mergedTable,
  metricUnitMap,
  percentageToHeartRate,
  periodAllowsSport,
  thresholdZones,
  vmaZones,
  zoneModelChoices,
  zoneModelSport,
} from '@openathlete/shared';

import {
  addDaysToDateKey,
  startOfZonedDay,
  zonedClock,
} from 'src/common/utils/time-zone';
import {
  TrainingZoneService,
  ZoneTargetsRemovedException,
} from 'src/modules/core/services/training-zone.service';

import { AthleteScope, ToolError, athleteIdInput, run } from '../context';
import { daysBetween, localDate } from '../dates';
import {
  PeriodKind,
  metricTypeInput,
  periodKinds,
  periodSchema,
  toPeriod,
} from '../presenters';
import { ToolRegistrar, WRITE, registerTool } from './deps';

const DEFAULT_NAMES: Record<PeriodKind, string> = {
  training: 'Training block',
  travel: 'Travel',
  illness: 'Illness',
  injury: 'Injury',
  unavailable: 'Unavailable',
};

const periodOutput = (healthFree: boolean) =>
  periodSchema(healthFree).extend({
    sessionsInside: z
      .array(
        z.object({
          eventId: z.number(),
          name: z.string(),
          date: z.string(),
          sport: z.nativeEnum(SPORT_TYPE).optional(),
          possible: z
            .boolean()
            .describe('Whether the period leaves the sport possible'),
        }),
      )
      .describe(
        'Sessions still planned during the period: move, lighten, delete or change the sport of those that are not possible',
      ),
  });

const allowedSportsInput = z
  .array(z.nativeEnum(SPORT_TYPE))
  .max(Object.keys(SPORT_TYPE).length)
  .describe(
    'For a period without training: the only sports still possible, e.g. RUNNING on a trip without a bike. Exact sports: list TRAIL_RUNNING too if trails are fine. Empty: no training at all',
  );

const colorInput = z
  .enum(CYCLE_COLOR_NAMES)
  .describe(
    'Calendar colour, e.g. one per kind of block; new periods are blue. Periods without training are drawn hatched grey whatever their colour',
  );

const metricsOutput = z.object({
  saved: z.array(
    z.object({
      type: z.string(),
      value: z.number(),
      unit: z.string(),
      date: z.string(),
    }),
  ),
});

const zoneOutput = z.object({
  zoneId: z.number(),
  type: z.string(),
  name: z.string(),
  min: z.union([z.number(), z.string()]),
  max: z.union([z.number(), z.string()]),
});

const PACE_PATTERN = /^(\d{1,2}):([0-5]\d)$/;
/** Pace zones are stored in decimal minutes per km */
const paceToDecimal = (value: string) => {
  const [, minutes, seconds] = PACE_PATTERN.exec(value)!;
  return Number(minutes) + Number(seconds) / 60;
};
const decimalToPace = (minutes: number) => {
  const seconds = Math.round(minutes * 60);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const zoneBound = () =>
  z
    .union([z.number().nonnegative(), z.string().regex(PACE_PATTERN)])
    .describe('bpm or W as a number, pace as "m:ss" per km');

const zoneSetOutput = z.object({
  type: z.string(),
  sports: z.array(z.string()),
  zones: z.array(
    z.object({
      zoneId: z.number(),
      name: z.string(),
      min: z.union([z.number(), z.string()]),
      max: z.union([z.number(), z.string()]),
    }),
  ),
  trimmed: z
    .array(
      z.object({ zoneIds: z.array(z.number()), sports: z.array(z.string()) }),
    )
    .describe(
      'Other sets that gave up these sports, with the sports they keep',
    ),
  removed: z
    .array(z.object({ zoneCount: z.number(), sports: z.array(z.string()) }))
    .describe('Other sets deleted because these sports were all they had'),
  retargetedSessions: z
    .number()
    .describe(
      'Planned sessions of these sports moved to the zone of the same rank in this set',
    ),
  sessionsWithoutZone: z
    .array(
      z.object({ eventId: z.number(), name: z.string(), date: z.string() }),
    )
    .describe(
      'Planned sessions with a step that lost its zone (force): it may reach watches without a target',
    ),
});

const presentZoneSet = (
  type: TrainingZoneType,
  sports: SportType[],
  result: Awaited<ReturnType<TrainingZoneService['replaceSet']>>,
  day: (instant: Date) => string,
): z.infer<typeof zoneSetOutput> => {
  const shown = (value: number) =>
    type === 'PACE' ? decimalToPace(value) : value;
  return {
    type,
    sports,
    zones: result.set.map((zone) => ({
      zoneId: zone.trainingZoneId,
      name: zone.name,
      min: shown(zone.values[0].min),
      max: shown(zone.values[0].max),
    })),
    trimmed: result.trimmed,
    removed: result.removed.map((set) => ({
      zoneCount: set.zoneIds.length,
      sports: set.sports,
    })),
    retargetedSessions: result.retargeted,
    sessionsWithoutZone: result.sessionsLosingZones.map((session) => ({
      eventId: session.eventId,
      name: session.name,
      date: day(session.startDate),
    })),
  };
};

const forceInput = z
  .boolean()
  .optional()
  .describe(
    'Remove zones that planned sessions target. Only after telling the user which sessions lose their target',
  );

/** The refusal of a change that would remove targeted zones, for the assistant */
async function replacingSet<T>(
  day: (instant: Date) => string,
  replace: () => Promise<T>,
): Promise<T> {
  try {
    return await replace();
  } catch (error) {
    if (!(error instanceof ZoneTargetsRemovedException)) throw error;
    const sessions = error.sessions
      .map(
        (session) =>
          `${session.eventId} "${session.name}" on ${day(session.startDate)} (${session.zoneNames.join(', ')})`,
      )
      .join(', ');
    throw new ToolError(
      `Nothing changed: these planned sessions target zones they would lose: ${sessions}. Keep as many zones, or tell the user and call again with force: true; those steps may then reach watches without a target.`,
    );
  }
}

const zoneMetric = z.enum([
  'HR_THRESHOLD',
  'HR_MAX',
  'FTP_CYCLING',
  'FTP_RUNNING',
  'PACE_THRESHOLD',
  'VMA',
]);
const zoneModel = z.enum(['friel', 'coggan', 'palladino', 'vance', 'stryd']);

function modelRanges(
  sport: SportType,
  metric: z.infer<typeof zoneMetric>,
  value: number,
  model?: z.infer<typeof zoneModel>,
  merged?: boolean,
) {
  const family = zoneModelSport([sport]);
  const heartRate = metric === 'HR_MAX' || metric === 'HR_THRESHOLD';
  const power = metric === 'FTP_RUNNING' || metric === 'FTP_CYCLING';
  if (!heartRate && family !== (metric === 'FTP_CYCLING' ? 'bike' : 'run')) {
    throw new ToolError(`${metric} does not match the sport ${sport}.`);
  }
  if (!(value > 0) || !Number.isFinite(value))
    throw new ToolError('Give a positive threshold.');
  if (metric === 'HR_MAX' || metric === 'VMA') {
    if (model || merged)
      throw new ToolError(
        `${metric} uses fixed percentages. Omit model and merged.`,
      );
    if (metric === 'VMA')
      return { type: TRAINING_ZONE_TYPE.PACE, zones: vmaZones(value) };
    if (!isValidMaxHeartRate(value) || value < 20)
      throw new ToolError('Give a valid maximum heart rate in whole bpm.');
    return {
      type: TRAINING_ZONE_TYPE.HEARTRATE,
      zones: DEFAULT_HEART_RATE_PERCENTAGES.map((range, index) => ({
        name: `Zone ${index + 1}`,
        ...percentageToHeartRate(range, value),
      })),
    };
  }
  const type = heartRate
    ? TRAINING_ZONE_TYPE.HEARTRATE
    : power
      ? TRAINING_ZONE_TYPE.POWER
      : TRAINING_ZONE_TYPE.PACE;
  const choice = zoneModelChoices(type, [sport]).find(
    (item) =>
      item.table.sport === family && (!model || item.model.id === model),
  );
  if (!choice)
    throw new ToolError(`No matching zone model for ${sport} and ${metric}.`);
  const table = merged ? mergedTable(choice.table) : choice.table;
  const zones = thresholdZones(
    type,
    type === TRAINING_ZONE_TYPE.PACE ? 60 / value : value,
    table,
    (zone) => ({
      name: `Zone ${zone.id}`,
      description: '',
    }),
  );
  if (!zones) throw new ToolError('Cannot build zones from this threshold.');
  return { type, zones };
}

export const registerAthleteWriteTools: ToolRegistrar = (server, ctx, deps) => {
  const prisma = deps.prisma;
  const kinds = periodKinds(ctx.healthFree);
  const periodResult = periodOutput(ctx.healthFree);

  /** First instant of `start` to the last of `end`, local days included */
  const span = (scope: AthleteScope, start: string, end: string) => {
    if (daysBetween(start, end) < 0) {
      throw new ToolError('endDate is before startDate.');
    }
    if (daysBetween(start, end) > 366) {
      throw new ToolError('A period lasts at most a year.');
    }
    return {
      startDate: startOfZonedDay(start, scope.timeZone),
      endDate: new Date(
        startOfZonedDay(addDaysToDateKey(end, 1), scope.timeZone).getTime() - 1,
      ),
    };
  };

  const present = async (cycleId: number, scope: AthleteScope) => {
    const period = await prisma.cycle.findUniqueOrThrow({
      where: { cycleId },
    });
    const sessions = await prisma.event.findMany({
      where: {
        athleteId: scope.athleteId,
        type: { in: ['TRAINING', 'COMPETITION'] },
        startDate: { gte: period.startDate, lte: period.endDate },
        // Done sessions are history, not something to rearrange
        NOT: [
          { training: { relatedActivityId: { not: null } } },
          { training: { doneAt: { not: null } } },
          { competition: { relatedActivityId: { not: null } } },
        ],
      },
      select: {
        eventId: true,
        name: true,
        startDate: true,
        training: { select: { sport: true } },
        competition: { select: { sport: true } },
      },
      orderBy: { startDate: 'asc' },
    });
    const day = (instant: Date) => zonedClock(instant, scope.timeZone).date;
    return {
      ...toPeriod(period, day, ctx.healthFree),
      sessionsInside: sessions.map((session) => {
        const sport = session.training?.sport ?? session.competition?.sport;
        return {
          eventId: session.eventId,
          name: session.name,
          date: day(session.startDate),
          ...(sport && { sport: sport as SPORT_TYPE }),
          possible: sport
            ? periodAllowsSport(period, sport)
            : period.kind === 'TRAINING',
        };
      }),
    };
  };

  /** A period the user may change, with its athlete */
  const periodOf = async (periodId: number) => {
    const period = await prisma.cycle.findUnique({
      where: { cycleId: periodId },
    });
    if (!period?.athleteId || !ctx.athleteIds.includes(period.athleteId)) {
      throw new ToolError(
        `Period ${periodId} not found: get_athlete_context and get_calendar list the periods.`,
      );
    }
    return { period, scope: await ctx.athlete(period.athleteId) };
  };

  registerTool(
    server,
    'create_period',
    {
      title: 'Add a period',
      description: ctx.healthFree
        ? 'Marks days on the calendar: a training block (base, build, peak, taper...) or a time without training (travel, or unavailable), in which allowedSports may stay possible. Returns the sessions still planned inside it: adapt them next (move_sessions, update_session to lighten, delete_sessions).'
        : 'Marks days on the calendar: a training block (base, build, peak, taper...) or a time without training (travel, illness, injury, or unavailable), in which allowedSports may stay possible. Returns the sessions still planned inside it: adapt them next (move_sessions, update_session to lighten, delete_sessions). Record an illness or injury as soon as the athlete reports it. A period is the time off drawn on the calendar (cycle.kind = INJURY); log_injury is the entry in the athlete injury log, with the body part, the pain score and a status. The two are independent; a real injury usually wants both: create_period blocks the sessions, log_injury records what hurts.',
      inputSchema: {
        athleteId: athleteIdInput,
        kind: z.enum(kinds),
        startDate: localDate(),
        endDate: localDate().describe(
          'Last day, included; a guess is fine, it can be changed',
        ),
        name: z
          .string()
          .min(1)
          .max(100)
          .optional()
          .describe('Default: the kind'),
        description: z
          .string()
          .max(2000)
          .optional()
          .describe(
            ctx.healthFree
              ? 'E.g. the goal of the block'
              : 'E.g. symptoms, or the goal of the block',
          ),
        allowedSports: allowedSportsInput.optional(),
        color: colorInput.optional(),
      },
      outputSchema: periodResult,
      annotations: WRITE,
    },
    ({
      athleteId,
      kind,
      startDate,
      endDate,
      name,
      description,
      allowedSports,
      color,
    }) =>
      run(periodResult, async () => {
        const scope = await ctx.athlete(athleteId);
        const cycle = await deps.cycles.createCycle(ctx.user, {
          athleteId: scope.athleteId,
          name: name ?? DEFAULT_NAMES[kind],
          description: description ?? '',
          kind: kind.toUpperCase() as CYCLE_KIND,
          ...(allowedSports && { allowedSports }),
          ...(color && { color: CYCLE_COLOR_PALETTE[color] }),
          ...span(scope, startDate, endDate),
        });
        return present(cycle.cycleId, scope);
      }),
  );

  registerTool(
    server,
    'update_period',
    {
      title: 'Change a period',
      description: ctx.healthFree
        ? 'Changes the dates, name, kind, possible sports, description or colour of a period, e.g. to end a time off earlier or later than first thought.'
        : 'Changes the dates, name, kind, possible sports, description or colour of a period, e.g. to end an illness earlier or later than first thought.',
      inputSchema: {
        periodId: z.number().int(),
        startDate: localDate().optional(),
        endDate: localDate().optional(),
        kind: z.enum(kinds).optional(),
        name: z.string().min(1).max(100).optional(),
        description: z.string().max(2000).optional(),
        allowedSports: allowedSportsInput.optional(),
        color: colorInput.optional(),
      },
      outputSchema: periodResult,
      annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    },
    ({
      periodId,
      startDate,
      endDate,
      kind,
      name,
      description,
      allowedSports,
      color,
    }) =>
      run(periodResult, async () => {
        const { period, scope } = await periodOf(periodId);
        const day = (instant: Date) => zonedClock(instant, scope.timeZone).date;
        await deps.cycles.updateCycle(ctx.user, periodId, {
          ...(name && { name }),
          ...(description !== undefined && { description }),
          ...(kind && { kind: kind.toUpperCase() as CYCLE_KIND }),
          ...(allowedSports && { allowedSports }),
          ...(color && { color: CYCLE_COLOR_PALETTE[color] }),
          ...((startDate || endDate) &&
            span(
              scope,
              startDate ?? day(period.startDate),
              endDate ?? day(period.endDate),
            )),
        });
        return present(periodId, scope);
      }),
  );

  registerTool(
    server,
    'delete_period',
    {
      title: 'Delete a period',
      description: 'Removes a period from the calendar. Its sessions stay.',
      inputSchema: { periodId: z.number().int() },
      outputSchema: z.object({ deleted: z.number() }),
      annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    },
    ({ periodId }) =>
      run(z.object({ deleted: z.number() }), async () => {
        await periodOf(periodId);
        await deps.cycles.deleteCycle(ctx.user, periodId);
        return { deleted: 1 };
      }),
  );

  registerTool(
    server,
    'log_metrics',
    {
      title: 'Record metrics',
      description: `Records measurements: weight, resting heart rate, HRV, sleep, a new VMA or FTP after a test... Units: ${[
        'WEIGHT',
        'HR_REST',
        'HR_MAX',
        'HR_THRESHOLD',
        'HRV_LAST_NIGHT_AVG',
        'SLEEP_DURATION',
        'VMA',
        'PACE_THRESHOLD',
        'FTP_CYCLING',
        'FTP_RUNNING',
        'VO2MAX',
      ]
        .map((type) => `${type} ${metricUnitMap[type as MetricType]}`)
        .join(
          ', ',
        )}. New HR max, threshold, VMA or FTP values change how workout percentages and load are computed.${
        ctx.healthFree
          ? ''
          : ' To rebuild zones too, follow with apply_zone_model for the sport.'
      }`,
      inputSchema: {
        athleteId: athleteIdInput,
        entries: z
          .array(
            z.object({
              type: metricTypeInput(ctx.healthFree),
              value: z.number().finite(),
              date: localDate().optional().describe('Default: today'),
              // Free text that could carry symptoms: not in the health-free profile
              ...(!ctx.healthFree && {
                notes: z.string().max(500).optional(),
              }),
            }),
          )
          .min(1)
          .max(30),
      },
      outputSchema: metricsOutput,
      annotations: WRITE,
    },
    ({ athleteId, entries }) =>
      run(metricsOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const saved = [];
        for (const entry of entries) {
          const zeroAllowed =
            entry.type.startsWith('DAILY_') ||
            entry.type.startsWith('STRESS_') ||
            entry.type.startsWith('BODY_BATTERY_') ||
            [
              'SLEEP_SCORE',
              'SLEEP_REM_DURATION',
              'SLEEP_DEEP_DURATION',
              'SLEEP_LIGHT_DURATION',
              'SLEEP_AWAKE_DURATION',
              'NAP_DURATION',
              'SKIN_TEMP_DEVIATION',
            ].includes(entry.type);
          if (
            (entry.value < 0 && entry.type !== 'SKIN_TEMP_DEVIATION') ||
            (entry.value === 0 && !zeroAllowed)
          )
            throw new ToolError(`${entry.type}: invalid measurement value.`);
          const date = entry.date ?? scope.today;
          if (date > scope.today) {
            throw new ToolError(`${entry.type}: ${date} is in the future.`);
          }
          const metric = await deps.metrics.createMetric(
            ctx.user,
            {
              type: entry.type as METRIC_TYPE,
              value: entry.value,
              // Metrics are stored by date, without a time
              date: new Date(`${date}T00:00:00Z`),
              notes: (entry as { notes?: string }).notes || undefined,
            },
            scope.athleteId,
          );
          saved.push({
            type: metric.type,
            value: metric.value,
            unit: metricUnitMap[metric.type] ?? '',
            date,
          });
        }
        return { saved };
      }),
  );

  // While the ChatGPT plugin is in OpenAI's review, the health-free profile
  // keeps its tool list: set tools only elsewhere, as for activity writes
  if (ctx.healthFree) {
    registerTool(
      server,
      'update_training_zone',
      {
        title: 'Change a training zone',
        description:
          'Changes the bounds (and optionally the name) of one of the athlete training zones, e.g. after a threshold test. Heart rate in bpm, power in W, pace as m:ss per km. Workouts targeting the zone follow it.',
        inputSchema: {
          zoneId: z.number().int().describe('zoneId from get_athlete_context'),
          min: z
            .union([z.number().nonnegative(), z.string().regex(PACE_PATTERN)])
            .describe(
              'Lower bound, as get_athlete_context shows it (m:ss for pace)',
            ),
          max: z
            .union([z.number().positive(), z.string().regex(PACE_PATTERN)])
            .describe(
              'Upper bound, as get_athlete_context shows it (m:ss for pace)',
            ),
          name: z.string().min(1).max(60).optional(),
        },
        outputSchema: zoneOutput,
        annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
      },
      ({ zoneId, min, max, name }) =>
        run(zoneOutput, async () => {
          const zone = await prisma.trainingZone.findUnique({
            where: { trainingZoneId: zoneId },
            include: { values: true },
          });
          if (!zone || !ctx.athleteIds.includes(zone.athleteId)) {
            throw new ToolError(
              `Zone ${zoneId} not found: get_athlete_context lists the zones.`,
            );
          }
          if (!zone.values.length) {
            throw new ToolError(`Zone ${zoneId} has no range to change.`);
          }
          const isPace = zone.type === 'PACE';
          const read = (value: number | string) => {
            if (isPace !== (typeof value === 'string')) {
              throw new ToolError(
                isPace
                  ? 'Pace zones take paces as m:ss per km, e.g. "4:30".'
                  : `${zone.type} zones take numbers.`,
              );
            }
            return typeof value === 'string' ? paceToDecimal(value) : value;
          };
          const [low, high] = [read(min), read(max)];
          const updated = await deps.zones.update(ctx.user, zoneId, {
            name: name ?? zone.name,
            description: zone.description,
            color: zone.color,
            min: low,
            max: high,
            sports: zone.values[0].sports as SPORT_TYPE[],
          });
          const value = updated.values[0];
          return {
            zoneId,
            type: updated.type,
            name: updated.name,
            min: isPace ? decimalToPace(value.min) : value.min,
            max: isPace ? decimalToPace(value.max) : value.max,
          };
        }),
    );
    return;
  }

  registerTool(
    server,
    'apply_zone_model',
    {
      title: 'Build training zones from a threshold',
      description:
        'Replaces one sport’s zones using the latest logged measurement or a threshold supplied here. To save a test result, call log_metrics first. For heart rate use HR_THRESHOLD (Friel, or Coggan for cycling) or HR_MAX (six percentage zones). For power use FTP_CYCLING (Friel, or Coggan for seven zones) or FTP_RUNNING (Palladino, Vance or Stryd). For running pace use PACE_THRESHOLD (Friel) or VMA (five zones at 70, 80, 90 and 100% of VMA). Other sports keep their ranges.',
      inputSchema: {
        athleteId: athleteIdInput,
        sport: z.nativeEnum(SportType),
        metric: zoneMetric,
        threshold: z
          .union([z.number().positive(), z.string().regex(PACE_PATTERN)])
          .optional()
          .describe(
            'Overrides the logged value for this set only. Use bpm, watts or km/h. PACE_THRESHOLD also accepts m:ss per km.',
          ),
        model: zoneModel
          .optional()
          .describe(
            'Defaults to the first model listed for the metric. Omit for HR_MAX and VMA.',
          ),
        merged: z
          .boolean()
          .optional()
          .describe(
            'Merge the model into five zones. Omit for HR_MAX and VMA.',
          ),
        force: forceInput,
      },
      outputSchema: zoneSetOutput,
      annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    },
    ({ athleteId, sport, metric, threshold, model, merged, force }) =>
      run(zoneSetOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        if (typeof threshold === 'string' && metric !== 'PACE_THRESHOLD')
          throw new ToolError('Only PACE_THRESHOLD accepts m:ss per km.');
        const value =
          typeof threshold === 'string'
            ? 60 / paceToDecimal(threshold)
            : (threshold ??
              (await deps.metrics.getLatestMetrics(ctx.user, scope.athleteId))[
                metric
              ]?.value);
        if (value == null)
          throw new ToolError(
            `No ${metric} logged. Give a threshold or call log_metrics first.`,
          );
        const { type, zones } = modelRanges(
          sport,
          metric,
          value,
          model,
          merged,
        );
        const day = (instant: Date) => zonedClock(instant, scope.timeZone).date;
        const result = await replacingSet(day, () =>
          deps.zones.replaceSet(
            ctx.user,
            scope.athleteId,
            type,
            [sport],
            zones,
            {
              force,
            },
          ),
        );
        return presentZoneSet(type, [sport], result, day);
      }),
  );

  registerTool(
    server,
    'set_training_zones',
    {
      title: 'Set training zones',
      description:
        'Replaces all zones of one type for the given sports, e.g. after a threshold test or to change the number of zones. List every zone of the set, from the easiest: heart rate in bpm, power in W, pace as m:ss per km from the slowest zone, each zone from its fast end (min) to its slow end (max). Another set covering some of these sports gives them up, and is deleted if none remain. Existing zone IDs are reused when the sports match. Planned sessions of these sports follow their zone by rank; a call that would remove a zone they target changes nothing and lists them, unless force.',
      inputSchema: {
        athleteId: athleteIdInput,
        type: z.enum(['HEARTRATE', 'POWER', 'PACE']),
        sports: z
          .array(z.nativeEnum(SportType))
          .min(1)
          .describe(
            'Sports the set applies to, e.g. ["RUNNING"]; get_athlete_context shows each range with its sports when a type has several sets',
          ),
        zones: z
          .array(
            z.object({
              name: z.string().min(1).max(60).optional(),
              min: zoneBound(),
              max: zoneBound(),
            }),
          )
          .min(1)
          .max(10),
        force: forceInput,
      },
      outputSchema: zoneSetOutput,
      annotations: { ...WRITE, destructiveHint: true, idempotentHint: true },
    },
    ({ athleteId, type, sports, zones, force }) =>
      run(zoneSetOutput, async () => {
        const scope = await ctx.athlete(athleteId);
        const isPace = type === 'PACE';
        const read = (value: number | string) => {
          if (isPace !== (typeof value === 'string')) {
            throw new ToolError(
              isPace
                ? 'Pace zones take paces as m:ss per km, e.g. "4:30".'
                : `${type} zones take numbers.`,
            );
          }
          return typeof value === 'string' ? paceToDecimal(value) : value;
        };
        const ranges = zones.map((zone) => ({
          name: zone.name,
          min: read(zone.min),
          max: read(zone.max),
        }));
        const day = (instant: Date) => zonedClock(instant, scope.timeZone).date;
        const result = await replacingSet(day, () =>
          deps.zones.replaceSet(
            ctx.user,
            scope.athleteId,
            type,
            sports,
            ranges,
            {
              force,
            },
          ),
        );
        return presentZoneSet(type, sports, result, day);
      }),
  );
};
