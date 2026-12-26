import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { Prisma, SportType } from '@openathlete/database';
import {
  ActivityStream,
  SPORT_TYPE,
  routeCandidatesQuerySchema,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { compressActivityStream } from '../helpers/activity-stream';
import { EventBulkService } from './event-bulk.service';
import { SOURCE_INCLUDE, copyTo } from './event-copy';
import { EventService } from './event.service';
import { TrainingRouteService } from './training-route.service';

// An ESM package Jest cannot load: Node's own require loads it for the export
jest.mock('@garmin/fitsdk', () =>
  process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  ),
);

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const TRAINING_EVENT_ID = 3001;
/** Athlete of the coach in the fixture, who also coaches the athlete */
const COACH_ATHLETE_ID = 2002;

const TRACK: ActivityStream = {
  latlng: [[], [51.05, 13.73], [51.06, 13.74], [51.05, 13.73]],
  altitude: [110, 110, 130, 110],
  heartrate: [100, 120, 150, 140],
};

describe('the route of a planned run (PostgreSQL)', () => {
  let prisma: PrismaService;
  let routes: TrainingRouteService;
  let events: EventService;
  let bulk: EventBulkService;
  const athlete = {
    userId: DELETED_USER_ID,
    email: 'athlete@example.com',
    athlete: { athleteId: DELETED_ATHLETE_ID },
    coachAthletes: [],
  } as unknown as AuthUser;
  const coach = {
    userId: 1002,
    email: 'coach@example.com',
    athlete: { athleteId: COACH_ATHLETE_ID },
    coachAthletes: [{ athleteId: DELETED_ATHLETE_ID }],
  } as unknown as AuthUser;
  const stranger = {
    userId: 1002,
    email: 'coach@example.com',
    athlete: { athleteId: COACH_ATHLETE_ID },
    coachAthletes: [],
  } as unknown as AuthUser;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    // No watch to clear a deleted session from
    const noExports = {
      deleteExportsForWorkout: () => Promise.resolve(),
    } as never;
    const abilities = new CaslAbilityFactory();
    routes = new TrainingRouteService(prisma, abilities);
    events = new EventService(
      prisma,
      abilities,
      new EventEmitter2(),
      noExports,
      noExports,
      noExports,
      noExports,
    );
    bulk = new EventBulkService(prisma, abilities, events);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
    await prisma.trainingRoute.deleteMany();
  });

  const addRun = async ({
    name = 'Run',
    day = 1,
    athleteId = DELETED_ATHLETE_ID,
    stream = TRACK as ActivityStream | null,
    ...activity
  }: {
    name?: string;
    day?: number;
    athleteId?: number;
    stream?: ActivityStream | null;
    sport?: SportType;
    distance?: number;
    elevationGain?: number;
    provider?: 'GARMIN';
    deviceName?: string;
  } = {}) => {
    const startDate = new Date(Date.UTC(2025, 5, day, 8));
    const { eventId } = await prisma.event.create({
      data: {
        name,
        type: 'ACTIVITY',
        startDate,
        endDate: startDate,
        athleteId,
        activity: {
          create: {
            distance: 10_000,
            elevationGain: 100,
            externalId: `route-${name}-${day}-${athleteId}`,
            averageSpeed: 3,
            maxSpeed: 4,
            movingTime: 3300,
            sport: 'RUNNING',
            ...activity,
            ...(stream && {
              stream: compressActivityStream(
                stream,
              ) as unknown as Prisma.InputJsonValue,
            }),
          },
        },
      },
    });
    return eventId;
  };
  const names = async (query: Record<string, string> = {}, user = athlete) =>
    (
      await routes.candidates(
        user,
        TRAINING_EVENT_ID,
        routeCandidatesQuerySchema.parse(query),
      )
    ).runs.map(({ name }) => name);

  it('offers the runs with a GPS track only, newest first', async () => {
    await addRun({ name: 'Old', day: 1 });
    await addRun({ name: 'Trail', day: 3, sport: 'TRAIL_RUNNING' });
    await addRun({ name: 'Treadmill', day: 4, stream: { heartrate: [1, 2] } });
    await addRun({ name: 'By hand', day: 5, stream: null });
    await addRun({ name: 'Empty track', day: 6, stream: { latlng: [] } });
    await addRun({ name: 'Zwift', day: 7, sport: 'VIRTUAL_RUN' });
    await addRun({ name: 'Ride', day: 8, sport: 'CYCLING' });
    await addRun({ name: 'Coach', day: 9, athleteId: COACH_ATHLETE_ID });

    expect(await names()).toEqual(['Trail', 'Old']);
    // The coach plans with the runs of the athlete, not with their own
    expect(await names({}, coach)).toEqual(['Trail', 'Old']);
  });

  it('filters by name, sport, distance, elevation gain and date', async () => {
    await addRun({ name: 'Elbe loop', day: 1, distance: 8000 });
    await addRun({
      name: 'Heath',
      day: 9,
      distance: 15_000,
      elevationGain: 400,
      sport: 'TRAIL_RUNNING',
    });
    expect(await names({ name: 'elbe' })).toEqual(['Elbe loop']);
    expect(await names({ sport: 'TRAIL_RUNNING' })).toEqual(['Heath']);
    expect(await names({ maxDistance: '8000' })).toEqual(['Elbe loop']);
    expect(await names({ minDistance: '8001' })).toEqual(['Heath']);
    expect(await names({ minElevationGain: '200' })).toEqual(['Heath']);
    expect(await names({ maxElevationGain: '200' })).toEqual(['Elbe loop']);
    expect(await names({ since: '2025-06-05T00:00:00Z' })).toEqual(['Heath']);
  });

  it('pages through every run once', async () => {
    for (let day = 1; day <= 23; day++) await addRun({ name: `R${day}`, day });
    const first = await routes.candidates(athlete, TRAINING_EVENT_ID, {});
    expect(first.runs).toHaveLength(20);
    const second = await routes.candidates(athlete, TRAINING_EVENT_ID, {
      cursor: first.nextCursor!,
    });
    expect(second.runs.map(({ name }) => name)).toEqual(['R3', 'R2', 'R1']);
    expect(second.nextCursor).toBeNull();
  });

  it('keeps a copy of the way, whatever becomes of the run', async () => {
    const run = await addRun({
      name: 'Elbe',
      provider: 'GARMIN',
      deviceName: 'fenix 8',
    });
    const set = await routes.set(athlete, TRAINING_EVENT_ID, {
      activityEventId: run,
    });
    expect(set).toEqual({
      name: 'Elbe',
      distance: 10_000,
      elevationGain: 100,
      points: expect.any(Array),
      source: 'Garmin fenix 8',
      recordedAt: new Date('2025-06-01T08:00:00Z'),
    });
    expect(set.points[0]).toEqual([51.05, 13.73, 110]);
    expect(set.points).toContainEqual([51.06, 13.74, 130]);

    await prisma.eventActivity.delete({ where: { eventId: run } });
    await prisma.event.delete({ where: { eventId: run } });
    expect(await routes.get(athlete, TRAINING_EVENT_ID)).toEqual(set);

    const other = await addRun({ name: 'Other', day: 2 });
    await routes.set(coach, TRAINING_EVENT_ID, { activityEventId: other });
    expect(await prisma.trainingRoute.count()).toBe(1);
    expect(await routes.get(athlete, TRAINING_EVENT_ID)).toMatchObject({
      name: 'Other',
      source: null,
    });

    await routes.remove(athlete, TRAINING_EVENT_ID);
    expect(await routes.get(athlete, TRAINING_EVENT_ID)).toBeNull();
    await expect(
      routes.remove(athlete, TRAINING_EVENT_ID),
    ).resolves.toBeUndefined();
  });

  it('refuses what is not the athlete’s, not a run or has no track', async () => {
    const own = await addRun();
    const coachRun = await addRun({ athleteId: COACH_ATHLETE_ID });
    const ride = await addRun({ name: 'Ride', sport: 'CYCLING' });
    const treadmill = await addRun({ name: 'Treadmill', stream: null });
    const set = (user: AuthUser, activityEventId: number, eventId = 3001) =>
      routes.set(user, eventId, { activityEventId });

    await expect(set(stranger, own)).rejects.toThrow(NotFoundException);
    await expect(routes.get(stranger, 3001)).rejects.toThrow(NotFoundException);
    await expect(routes.remove(stranger, 3001)).rejects.toThrow(
      NotFoundException,
    );
    await expect(routes.candidates(stranger, 3001, {})).rejects.toThrow(
      NotFoundException,
    );
    // The coach reads both athletes, yet one's run is not the other's route
    await expect(set(coach, coachRun)).rejects.toThrow(NotFoundException);
    await expect(set(athlete, ride)).rejects.toThrow(NotFoundException);
    await expect(set(athlete, treadmill)).rejects.toThrow(BadRequestException);
    // An activity is not a plan
    await expect(set(athlete, own, own)).rejects.toThrow(NotFoundException);

    await prisma.eventTraining.update({
      where: { eventId: 3001 },
      data: { sport: SPORT_TYPE.CYCLING },
    });
    await expect(set(athlete, own)).rejects.toThrow(BadRequestException);
  });

  it('goes with the athlete’s own copies, never to someone else', async () => {
    await routes.set(athlete, TRAINING_EVENT_ID, {
      activityEventId: await addRun(),
    });
    const [copy] = await bulk.duplicate(athlete, {
      eventIds: [TRAINING_EVENT_ID],
      offsetDays: 7,
    });
    expect(await routes.get(athlete, copy.eventId)).toEqual(
      await routes.get(athlete, TRAINING_EVENT_ID),
    );
    const duplicate = await events.duplicateEventComplete(
      athlete,
      TRAINING_EVENT_ID,
    );
    expect(await routes.get(athlete, duplicate.eventId)).toMatchObject({
      name: 'Run',
    });
    // The calendar's payload stays free of it
    expect(JSON.stringify([copy, duplicate])).not.toContain('13.73');

    const source = await prisma.event.findUniqueOrThrow({
      where: { eventId: TRAINING_EVENT_ID },
      include: SOURCE_INCLUDE,
    });
    for (const athleteId of [COACH_ATHLETE_ID, null]) {
      const data = copyTo(source, {
        athleteId,
        startDate: source.startDate,
        endDate: source.endDate,
        steps: [],
        keepLoad: false,
      });
      expect(data.training?.create).not.toHaveProperty('route');
    }
  });

  it('is a GPX file without times, for whoever may read the session', async () => {
    const run = await addRun({
      name: 'Elbe & back',
      stream: { ...TRACK, time: [0, 10, 20, 30] },
      provider: 'GARMIN',
      deviceName: 'fenix 8',
    });
    await expect(routes.getGpx(athlete, TRAINING_EVENT_ID)).rejects.toThrow(
      NotFoundException,
    );
    await routes.set(athlete, TRAINING_EVENT_ID, { activityEventId: run });

    const { content, fileName } = await routes.getGpx(coach, TRAINING_EVENT_ID);
    expect(fileName).toBe('2025-06-01-Elbe-back.gpx');
    expect(content).toContain('<name>Elbe &amp; back</name>');
    expect(content).toContain('<src>Garmin fenix 8</src>');
    expect(content).toContain('<trkpt lat="51.0600000" lon="13.7400000">');
    expect(content).toContain('<ele>130.0</ele>');
    const track = content.slice(content.indexOf('<trk>'));
    expect(track).not.toMatch(/<time>|gpxtpx/);
    await expect(routes.getGpx(stranger, TRAINING_EVENT_ID)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('is deleted with its session', async () => {
    await routes.set(athlete, TRAINING_EVENT_ID, {
      activityEventId: await addRun(),
    });
    await events.deleteEvent(athlete, TRAINING_EVENT_ID);
    expect(await prisma.trainingRoute.count()).toBe(0);
  });
});
