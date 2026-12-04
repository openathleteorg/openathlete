import { subject } from '@casl/ability';

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@openathlete/database';
import {
  CHECK_MIN_RUNS,
  CHECK_WINDOW_DAYS,
  FTP_MODEL_SPORTS,
  TrainingCheckDto,
  cardiacScores,
  compareWindows,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

const DAY_MS = 86_400_000;
/** A band of output read in passing says nothing */
const MIN_BAND_SECONDS = 60;
/** Power is the basis when nearly every run has it */
const POWER_SHARE = 0.8;
/** Width of the bands of activity_profile_bin: 10 W, half a km/h */
const POWER_BAND_W = 10;
const SPEED_BAND_MS = 0.5 / 3.6;

interface BandRow {
  activityId: number;
  eventId: number;
  date: Date;
  current: boolean;
  kind: 'FLAT_POWER' | 'FLAT_SPEED';
  band: number;
  seconds: number;
  heartrate: number;
}

/**
 * The training check of a runner: heart rate at the same output on flat
 * ground, the last six weeks against the six before. The method, its
 * sources and how often it errs are in training-check.ts of the shared
 * library.
 */
@Injectable()
export class TrainingCheckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
  ) {}

  async getCheck(
    user: AuthUser,
    /** Absent: the athlete asking */
    asked: number | undefined,
    now = new Date(),
  ): Promise<TrainingCheckDto> {
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: asked ?? user.athlete?.athleteId ?? 0 },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    const { athleteId } = athlete;
    const ability = await this.abilities.getFor({ user });
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }

    const split = new Date(now.getTime() - CHECK_WINDOW_DAYS * DAY_MS);
    const from = new Date(split.getTime() - CHECK_WINDOW_DAYS * DAY_MS);
    // The runs of both windows, as the end of a query joining `a` and `e`
    const runs = Prisma.sql`
      JOIN event e ON e.event_id = a.event_id
      WHERE e.athlete_id = ${athleteId}
        AND e.type = 'ACTIVITY'
        AND e.start_date >= ${from}
        AND e.start_date <= ${now}
        AND a.sport::text IN (${Prisma.join([...FTP_MODEL_SPORTS.running])})`;

    const bands = await this.prisma.$queryRaw<BandRow[]>`
      SELECT a.event_activity_id AS "activityId",
        e.event_id AS "eventId", e.start_date AS date,
        e.start_date >= ${split} AS current,
        p.kind::text AS kind, p.bin AS band,
        p.seconds::float8 AS seconds, p.value::float8 AS heartrate
      FROM activity_profile_bin p
      JOIN event_activity a ON a.event_activity_id = p.event_activity_id
      ${runs}
        AND p.kind IN ('FLAT_POWER', 'FLAT_SPEED')
        AND p.seconds >= ${MIN_BAND_SECONDS}`;

    return { from, split, to: now, fitness: fitnessOf(bands) };
  }
}

/**
 * Heart rate at the same output on flat ground. On running power when
 * nearly every run has it, else on grade-adjusted speed.
 */
function fitnessOf(bands: BandRow[]): TrainingCheckDto['fitness'] {
  const runsWith = (kind: BandRow['kind']) =>
    new Set(
      bands.filter((row) => row.kind === kind).map((row) => row.activityId),
    ).size;
  const powered = runsWith('FLAT_POWER');
  const basis: BandRow['kind'] =
    powered > 0 && powered >= POWER_SHARE * runsWith('FLAT_SPEED')
      ? 'FLAT_POWER'
      : 'FLAT_SPEED';
  const { runs, referenceBand } = cardiacScores(
    bands.filter((row) => row.kind === basis),
  );
  const scores = (current: boolean) =>
    runs.filter((run) => run.current === current).map((run) => run.score);
  const { status, ...figures } = compareWindows(scores(true), scores(false), {
    higherIsBetter: false,
  });
  const events = new Map(bands.map((row) => [row.activityId, row]));
  return {
    status,
    needed: CHECK_MIN_RUNS,
    ...figures,
    basis: basis === 'FLAT_POWER' ? 'POWER' : 'SPEED',
    reference:
      referenceBand === null
        ? null
        : // The middle of the band
          (referenceBand + 0.5) *
          (basis === 'FLAT_POWER' ? POWER_BAND_W : SPEED_BAND_MS),
    runs: runs
      .map((run) => {
        const { eventId, date } = events.get(run.activityId)!;
        return { eventId, date, score: run.score };
      })
      .sort((a, b) => a.date.getTime() - b.date.getTime()),
  };
}
