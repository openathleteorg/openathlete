import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { Prisma, SportType } from '@openathlete/database';
import {
  ActivityStream,
  MAX_COACH_ROUTES,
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
import { CoachRouteService } from './coach-route.service';
import { EventBulkService } from './event-bulk.service';
import { SOURCE_INCLUDE, copyTo } from './event-copy';
import { EventService } from './event.service';
import { RouteRunService } from './route-run.service';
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
  let library: CoachRouteService;
  let events: EventService;
  let bulk: EventBulkService;
  const lookUp = jest.fn();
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
    const runs = new RouteRunService(prisma, abilities);
    routes = new TrainingRouteService(prisma, abilities, runs, {
      surfaces: lookUp,
    } as never);
    library = new CoachRouteService(prisma, runs, routes);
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
    lookUp.mockReset();
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
    await prisma.trainingRoute.deleteMany();
    await prisma.coachRoute.deleteMany();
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
    const { runs } = await routes.candidates(athlete, TRAINING_EVENT_ID, {});
    expect(runs[0].averageSpeed).toBe(3);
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
      editable: true,
      name: 'Elbe',
      distance: 10_000,
      elevationGain: 100,
      descent: 100,
      grade: expect.any(Number),
      surfaces: null,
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

  it('looks up what it runs on once, for everyone and every copy', async () => {
    const surfaces = [{ group: 'nature', share: 100 }];
    const run = await addRun();
    await expect(routes.surfaces(athlete, TRAINING_EVENT_ID)).rejects.toThrow(
      NotFoundException,
    );
    await routes.set(athlete, TRAINING_EVENT_ID, { activityEventId: run });
    const [copy] = await bulk.duplicate(athlete, {
      eventIds: [TRAINING_EVENT_ID],
      offsetDays: 7,
    });
    await expect(routes.surfaces(stranger, TRAINING_EVENT_ID)).rejects.toThrow(
      NotFoundException,
    );
    lookUp.mockRejectedValueOnce(new Error('ROUTING_KEY_REQUIRED'));
    await expect(routes.surfaces(athlete, TRAINING_EVENT_ID)).rejects.toThrow(
      'ROUTING_KEY_REQUIRED',
    );
    lookUp.mockResolvedValue(surfaces);
    expect(await routes.surfaces(coach, TRAINING_EVENT_ID)).toEqual(surfaces);
    expect(await routes.surfaces(athlete, copy.eventId)).toEqual(surfaces);
    expect(await routes.surfaces(athlete, TRAINING_EVENT_ID)).toEqual(surfaces);
    expect(lookUp).toHaveBeenCalledTimes(2);
    expect(await routes.get(athlete, TRAINING_EVENT_ID)).toMatchObject({
      surfaces,
    });
    const [again] = await bulk.duplicate(athlete, {
      eventIds: [TRAINING_EVENT_ID],
      offsetDays: 14,
    });
    expect(await routes.get(athlete, again.eventId)).toMatchObject({
      surfaces,
    });

    // Another route has another ground
    const other = await addRun({ name: 'Other', day: 2 });
    expect(
      await routes.set(athlete, TRAINING_EVENT_ID, { activityEventId: other }),
    ).toMatchObject({ surfaces: null });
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

  describe('from the routes of the coach', () => {
    const file = (body: string, originalname = 'Heath loop.gpx') => ({
      originalname,
      buffer: Buffer.from(
        `<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">${body}</gpx>`,
      ),
    });
    const PLAN =
      '<rte><rtept lat="51.1" lon="13.7"/><rtept lat="51.2" lon="13.8"/></rte>';

    it('plans a copy that outlives the coach’s route', async () => {
      const kept = await library.upload(coach, file(PLAN), {});
      expect(kept).toMatchObject({ name: 'Heath loop', elevationGain: null });
      const set = await routes.set(coach, TRAINING_EVENT_ID, {
        coachRouteId: kept.coachRouteId,
      });
      expect(set).toEqual({
        name: 'Heath loop',
        distance: kept.distance,
        elevationGain: null,
        descent: null,
        grade: null,
        surfaces: null,
        points: [
          [51.1, 13.7, null],
          [51.2, 13.8, null],
        ],
        source: null,
        recordedAt: null,
        editable: true,
      });

      await library.remove(coach, kept.coachRouteId);
      expect(await routes.get(athlete, TRAINING_EVENT_ID)).toEqual(set);
      // Without the original, it is not known to be the coach's own
      expect(await routes.get(coach, TRAINING_EVENT_ID)).toMatchObject({
        editable: false,
      });
      const { content, fileName } = await routes.getGpx(
        athlete,
        TRAINING_EVENT_ID,
      );
      expect(content).toContain('lat="51.1000000"');
      expect(content).not.toContain('<ele>');
      expect(fileName).toMatch(/Heath-loop\.gpx$/);
    });

    it('is theirs alone: no one else reads, plans or changes it', async () => {
      const { coachRouteId } = await library.upload(coach, file(PLAN), {
        name: 'Secret',
      });
      expect(await library.list(athlete)).toEqual([]);
      for (const attempt of [
        () => library.get(athlete, coachRouteId),
        () => library.rename(athlete, coachRouteId, { name: 'Mine' }),
        () => library.remove(athlete, coachRouteId),
        () => routes.set(athlete, TRAINING_EVENT_ID, { coachRouteId }),
        // Even an athlete who coaches someone else
        () =>
          routes.set(
            { ...athlete, coachAthletes: [{ athleteId: COACH_ATHLETE_ID }] },
            TRAINING_EVENT_ID,
            { coachRouteId },
          ),
        // Nor does its owner reach the session of an athlete they left
        () => routes.set(stranger, TRAINING_EVENT_ID, { coachRouteId }),
      ]) {
        await expect(attempt()).rejects.toThrow(NotFoundException);
      }
      expect(await library.list(coach)).toMatchObject([{ name: 'Secret' }]);
    });

    it('serves an athlete too, in their own sessions', async () => {
      const { coachRouteId, name } = await library.upload(
        athlete,
        // As multer hands over “Höhe.gpx”
        file(PLAN, Buffer.from('Höhe.gpx').toString('latin1')),
        {},
      );
      expect(name).toBe('Höhe');
      expect(
        await routes.set(athlete, TRAINING_EVENT_ID, { coachRouteId }),
      ).toMatchObject({ name: 'Höhe', recordedAt: null });
    });

    it('lists the runs of an athlete before their session is saved', async () => {
      await addRun({ name: 'Theirs' });
      const names = async (user: AuthUser, athleteId?: number) =>
        (await library.listRuns(user, { athleteId })).runs.map(
          ({ name }) => name,
        );
      expect(await names(coach, DELETED_ATHLETE_ID)).toEqual(['Theirs']);
      expect(await names(athlete)).toEqual(['Theirs']);
      expect(await names(coach)).toEqual([]);
      expect(await names(stranger, DELETED_ATHLETE_ID)).toEqual([]);
    });

    it('takes the coach’s own runs, never those of an athlete', async () => {
      const own = await addRun({
        name: 'My run',
        athleteId: COACH_ATHLETE_ID,
        provider: 'GARMIN',
        deviceName: 'fenix 8',
      });
      const theirs = await addRun({ name: 'Theirs' });
      const { runs } = await library.listRuns(coach, {});
      expect(runs.map(({ name }) => name)).toEqual(['My run']);
      await expect(
        library.createFromRun(coach, { activityEventId: theirs }),
      ).rejects.toThrow(NotFoundException);

      const kept = await library.createFromRun(coach, { activityEventId: own });
      await library.rename(coach, kept.coachRouteId, { name: 'Hills' });
      expect(await library.get(coach, kept.coachRouteId)).toMatchObject({
        name: 'Hills',
        source: 'Garmin fenix 8',
        elevationGain: 100,
      });
      // The athlete does not learn when the coach ran there
      const set = await routes.set(coach, TRAINING_EVENT_ID, {
        coachRouteId: kept.coachRouteId,
      });
      expect(set).toMatchObject({ name: 'Hills', recordedAt: null });
    });

    it('refuses a missing or unreadable file, and more than it can hold', async () => {
      await expect(library.upload(coach, undefined, {})).rejects.toThrow(
        BadRequestException,
      );
      await expect(library.upload(coach, file(''), {})).rejects.toThrow(
        BadRequestException,
      );
      await prisma.coachRoute.createMany({
        data: Array.from({ length: MAX_COACH_ROUTES }, () => ({
          name: 'Full',
          distance: 1,
          points: [],
          userId: coach.userId,
        })),
      });
      await expect(library.upload(coach, file(PLAN), {})).rejects.toThrow(
        ConflictException,
      );
    });
  });

  it('is deleted with its session', async () => {
    await routes.set(athlete, TRAINING_EVENT_ID, {
      activityEventId: await addRun(),
    });
    await events.deleteEvent(athlete, TRAINING_EVENT_ID);
    expect(await prisma.trainingRoute.count()).toBe(0);
  });

  it('keeps a route planned on the map in the library of its owner', async () => {
    const points = Array.from(
      { length: 5 },
      (_, i): [number, number, number] => [51 + i / 100, 13, 100 + i * 10],
    );

    const saved = await library.createPlanned(athlete, {
      name: 'Along the river',
      points,
    });

    expect(saved).toMatchObject({ name: 'Along the river', elevationGain: 40 });
    expect(saved.distance).toBeCloseTo(4448, -2);
    const row = await prisma.coachRoute.findFirstOrThrow({
      where: { name: 'Along the river' },
    });
    expect(row.userId).toBe(DELETED_USER_ID);
    expect(row.source).toContain('OpenStreetMap');
  });

  it('keeps a changed copy only of a route that is one’s own to keep', async () => {
    const points: [number, number, number][] = [
      [51, 13, 100],
      [51.1, 13, 140],
      [51.2, 13, 100],
    ];
    const change = (user: AuthUser) =>
      library.createPlanned(user, {
        name: 'Changed',
        points,
        basedOn: { eventId: TRAINING_EVENT_ID },
      });
    const run = await addRun({ provider: 'GARMIN', deviceName: 'fenix 8' });
    const set = await routes.set(coach, TRAINING_EVENT_ID, {
      activityEventId: run,
    });
    // The run of the athlete: theirs to change, not the coach's to keep
    expect(set.editable).toBe(false);
    await expect(change(coach)).rejects.toThrow(NotFoundException);
    expect(await library.list(coach)).toEqual([]);
    expect((await routes.get(athlete, TRAINING_EVENT_ID))?.editable).toBe(true);
    expect((await change(athlete)).source).toMatch(/Garmin.*OpenStreetMap/);
    await expect(change(stranger)).rejects.toThrow(NotFoundException);

    // One of the coach's own
    const own = await library.createPlanned(coach, { name: 'Own', points });
    expect(
      await routes.set(coach, TRAINING_EVENT_ID, {
        coachRouteId: own.coachRouteId,
      }),
    ).toMatchObject({ editable: true });
    // Credited once, however often it is changed
    expect((await change(coach)).source).toBe(own.source);
    await expect(
      library.createPlanned(athlete, {
        name: 'Changed',
        points,
        basedOn: { coachRouteId: own.coachRouteId },
      }),
    ).rejects.toThrow(NotFoundException);
  });
});
