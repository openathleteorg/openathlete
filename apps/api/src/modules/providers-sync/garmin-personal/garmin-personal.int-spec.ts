import AdmZip from 'adm-zip';
import { Queue } from 'bullmq';

import {
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AuthGuard } from '@nestjs/passport';
import { Test } from '@nestjs/testing';

import { ApiEnvSchemaType, SPORT_TYPE } from '@openathlete/shared';

import type { ActivityFileService } from 'src/modules/stored-files/activity-file.service';

import { CoachActivityNoticeEvent } from '../../../events/coach-activity-notice.event';
import {
  COACH_USER_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from '../../auth/services/account-deletion.fixture';
import { AccountDeletionService } from '../../auth/services/account-deletion.service';
import { AccountExportService } from '../../auth/services/account-export.service';
import { OidcService } from '../../auth/services/oidc.service';
import { InstanceController } from '../../instance/instance.controller';
import { PrismaService } from '../../prisma/services/prisma.service';
import { QueueService } from '../../queue/queue.service';
import { StorageService } from '../../stored-files/storage.service';
import {
  GarminPersonalClient,
  GarminPersonalError,
} from './garmin-personal-client';
import { GarminPersonalController } from './garmin-personal-controller';
import { GarminPersonalMetricsController } from './garmin-personal-metrics-controller';
import {
  GarminPersonalMetricsService,
  MAX_METRICS_RATE_LIMIT_RETRIES,
  PersonalMetricsJob,
  personalMetricsRange,
} from './garmin-personal-metrics-service';
import { GarminPersonalScheduler } from './garmin-personal-processor';
import {
  GarminPersonalService,
  MAX_ACTIVITY_QUEUE_AGE_MS,
  PersonalActivityLeaseBusy,
  PersonalActivityRetryExpired,
  PersonalJob,
  extractPersonalFit,
} from './garmin-personal-service';

jest.mock('@garmin/fitsdk', () => {
  const sdk = process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  );
  class Decoder extends sdk.Decoder {
    read(options: unknown) {
      const result = super.read(options);
      for (const messages of Object.values(result.messages ?? {})) {
        if (!Array.isArray(messages)) continue;
        for (const message of messages)
          for (const [key, value] of Object.entries(message)) {
            if (Object.prototype.toString.call(value) === '[object Date]')
              message[key] = new Date((value as Date).getTime());
          }
      }
      return result;
    }
  }
  return { ...sdk, Decoder };
});

function activityZip(
  sport = 'cycling',
  fileType = 'activity',
  startIso = '2020-01-02T09:00:00Z',
  elapsed = 2,
) {
  const sdk = process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  );
  const encoder = new sdk.Encoder();
  const start = (Date.parse(startIso) - Date.UTC(1989, 11, 31)) / 1000;
  encoder.onMesg(0, {
    type: fileType,
    manufacturer: 'development',
    product: 1,
    timeCreated: start,
  });
  for (let i = 0; i < 3; i++)
    encoder.onMesg(20, {
      timestamp: start + i,
      distance: i * 3,
      power: 200,
      heartRate: 120,
    });
  encoder.onMesg(18, {
    startTime: start,
    timestamp: start + 2,
    totalElapsedTime: elapsed,
    totalTimerTime: 2,
    totalDistance: 6,
    totalAscent: 0,
    sport,
  });
  const zip = new AdmZip();
  zip.addFile('synthetic-ride.fit', Buffer.from(encoder.close()));
  return zip.toBuffer();
}

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) throw new Error('Use a disposable integration database');
const dto = {
  apiKey: 'synthetic-personal-key',
  activities: true,
  automatic: false,
};
const range = { startDate: '2020-01-01', endDate: '2020-01-28' };

describe('Garmin Personal ownership and sync (PostgreSQL + HTTP)', () => {
  let prisma: PrismaService;
  let service: GarminPersonalService;
  let metrics: GarminPersonalMetricsService;
  const metricJobs: PersonalMetricsJob[] = [];
  let app: INestApplication;
  let origin: string;
  let enabled = true;
  const config = {
    get: (key: string) =>
      ({
        GARMIN_PERSONAL_API_ENABLED: enabled,
        HASH_PEPPER: 'test-only-instance-pepper',
      })[key],
  };
  const jobs = new Map<
    string,
    { data: PersonalJob; timestamp: number; getState: () => Promise<string> }
  >();
  const queue = {
    addBulk: jest.fn(async (tasks: { data: PersonalMetricsJob }[]) => {
      metricJobs.push(...tasks.map((v) => v.data));
      return [];
    }),
    getJob: jest.fn(async (id: string) => jobs.get(id)),
    add: jest.fn(async (_name, data, opts) => {
      const job = {
        data,
        timestamp: Date.now(),
        getState: async () => 'waiting',
      };
      jobs.set(opts.jobId, job);
      return job;
    }),
  };
  const processing = {
    addActivityProcessingJob: jest.fn().mockResolvedValue({}),
    addTrainingLoadRecalcJob: jest.fn().mockResolvedValue({}),
    isTrainingLoadRecalculationPending: jest.fn().mockResolvedValue(false),
  };
  const emitter = { emit: jest.fn() };
  const client = {
    authorize: jest.fn(),
    get: jest.fn(),
    activities: jest.fn(),
    download: jest.fn(),
  };
  const send = (
    path: string,
    method = 'GET',
    body?: unknown,
    userId = DELETED_USER_ID,
  ) =>
    fetch(origin + '/provider/garmin-personal' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(userId ? { 'x-test-user': String(userId) } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const connection = () =>
    prisma.garminPersonalConnection.findFirstOrThrow({
      where: { athlete: { userId: DELETED_USER_ID } },
    });
  const personalActivities = () =>
    prisma.eventActivity.count({
      where: { externalId: { startsWith: 'garmin-personal:' } },
    });
  const finalAttempt = {
    finalAttempt: true,
    retryDelayMs: 60000,
    retryDeadline: Date.now() + MAX_ACTIVITY_QUEUE_AGE_MS,
  };
  const enqueueActivity = async (
    automatic = false,
    userId = DELETED_USER_ID,
    dates = range,
  ) => {
    await service.enqueue(userId, dates, automatic);
    const athlete = await prisma.athlete.findUniqueOrThrow({
      where: { userId },
    });
    const c = await prisma.garminPersonalConnection.findUniqueOrThrow({
      where: { athleteId: athlete.athleteId },
    });
    const queued = jobs.get(`personal-${c.id}-${c.version}`);
    if (!queued) throw new Error('Expected an activity queue job');
    return queued.data;
  };
  const run = async (automatic = false) =>
    service.run(await enqueueActivity(automatic), finalAttempt);

  const files = { keep: jest.fn() };

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new GarminPersonalService(
      prisma,
      client as unknown as GarminPersonalClient,
      config as unknown as ConfigService<ApiEnvSchemaType, true>,
      queue as unknown as Queue<PersonalJob>,
      processing as unknown as QueueService,
      emitter as unknown as EventEmitter2,
      files as unknown as ActivityFileService,
    );
    metrics = new GarminPersonalMetricsService(
      prisma,
      client as unknown as GarminPersonalClient,
      config as unknown as ConfigService<ApiEnvSchemaType, true>,
      queue as unknown as Queue,
      processing as unknown as QueueService,
    );
    const module = await Test.createTestingModule({
      controllers: [
        GarminPersonalController,
        GarminPersonalMetricsController,
        InstanceController,
      ],
      providers: [
        { provide: GarminPersonalService, useValue: service },
        { provide: GarminPersonalMetricsService, useValue: metrics },
        { provide: ConfigService, useValue: config },
        { provide: PrismaService, useValue: prisma },
        { provide: OidcService, useValue: { info: () => null } },
        { provide: StorageService, useValue: { isEnabled: () => false } },
      ],
    })
      .overrideGuard(AuthGuard('jwt'))
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          if (!req.headers['x-test-user']) throw new UnauthorizedException();
          req.user = { userId: Number(req.headers['x-test-user']) };
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });
  beforeEach(async () => {
    enabled = true;
    const tables = await prisma.$queryRaw<
      { table_name: string }[]
    >`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((v) => `"${v.table_name}"`).join(',')} RESTART IDENTITY CASCADE`,
    );
    // Seed atomically and avoid a separate disk commit for every fixture row.
    await prisma.$transaction(
      accountFixtureSql.map((sql) => prisma.$executeRawUnsafe(sql)),
    );
    // General account lifecycle tests seed both owners; import scenarios start disconnected.
    await prisma.garminPersonalConnection.deleteMany();
    jest.clearAllMocks();
    processing.isTrainingLoadRecalculationPending
      .mockReset()
      .mockResolvedValue(false);
    jobs.clear();
    metricJobs.length = 0;
    client.authorize.mockResolvedValue({
      apiKey: dto.apiKey,
      token: 'synthetic-bearer',
      expiresAt: Date.now() + 86400000,
    });
    client.get.mockResolvedValue({ timeZone: 'UTC' });
    client.activities.mockResolvedValue([
      { activityId: '987654', activityName: 'Synthetic ride' },
    ]);
    client.download.mockResolvedValue(activityZip());
    processing.addActivityProcessingJob.mockReset().mockResolvedValue({});
  });

  const history = { startDate: '2020-01-01', endDate: '2020-01-02' };
  const healthResponses = () =>
    client.get.mockImplementation(
      async (
        _credentials,
        path: string,
        params?: { date?: string; startDate?: string },
      ) => {
        const calendarDate =
          params?.date ?? params?.startDate ?? path.split('/').at(-1);
        if (path.includes('dailySleep'))
          return {
            dailySleepDTO: {
              calendarDate,
              sleepTimeSeconds: 24600,
              deepSleepSeconds: 4680,
              lightSleepSeconds: 16200,
              remSleepSeconds: 3720,
            },
          };
        if (path.includes('dailyHeartRate'))
          return { calendarDate, restingHeartRate: 48 };
        if (path.includes('bodyBattery'))
          return [{ date: calendarDate, charged: 40, drained: 50 }];
        if (path.includes('dailysummaries'))
          return {
            data: [{ calendarDate, movement: { steps: { value: 100 } } }],
          };
        if (path.includes('maxmet'))
          return [
            {
              generic: { calendarDate, vo2MaxValue: 58 },
              cycling: { calendarDate, vo2MaxValue: 59 },
            },
          ];
        if (path.includes('weight'))
          return [
            {
              calendarDate,
              weight: 62800,
              bmi: 21.48,
              bodyFat: 18.2,
              bodyWater: 55.1,
            },
          ];
        if (path.includes('fitnessage'))
          return {
            chronologicalAge: 40,
            fitnessAge: 35.2,
            previousFitnessAge: 35.2,
            components: {
              vigorousDaysAvg: { value: 4, stale: false, numOfWeeksForIm: 6 },
              rhr: { value: 54, stale: false },
              vigorousMinutesAvg: {
                value: 300,
                stale: false,
                numOfWeeksForIm: 6,
              },
              bmi: {
                value: 22.5,
                stale: false,
                lastMeasurementDate: calendarDate,
              },
            },
            lastUpdated: `${calendarDate}T00:00:00.0`,
          };
        return { hrvSummary: { calendarDate, lastNightAvg: 51 } };
      },
    );
  const startHealth = async () => {
    await service.connect(DELETED_USER_ID, { ...dto, metrics: true });
    healthResponses();
    await metrics.enqueue(DELETED_USER_ID, history);
  };
  it('requires separate wellness consent, authentication and ownership', async () => {
    expect((await send('/metrics', 'GET', undefined, 0)).status).toBe(401);
    await service.connect(DELETED_USER_ID, dto);
    expect((await send('/metrics/sync', 'POST', history)).status).toBe(400);
    expect(
      (await send('/metrics/sync', 'POST', { ...history, athleteId: 2002 }))
        .status,
    ).toBe(400);
    expect(
      (await send('/metrics/sync', 'POST', history, COACH_USER_ID)).status,
    ).toBe(400);
    expect(metricJobs).toHaveLength(0);
  });
  it('dispatches the latest days in bounded groups and declines a competing range', async () => {
    await service.connect(DELETED_USER_ID, { ...dto, metrics: true });
    healthResponses();
    expect(await metrics.enqueue(DELETED_USER_ID, range)).toEqual({
      queued: true,
    });
    const before = await metrics.status(DELETED_USER_ID);
    expect(before).toMatchObject({ ...range, days: 28, completed: 0 });
    expect(metricJobs.map((task) => task.date)).toEqual([
      '2020-01-28',
      '2020-01-27',
    ]);
    const response = await send('/metrics/sync', 'POST', history);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ queued: false });
    expect(await metrics.status(DELETED_USER_ID)).toEqual(before);
    await Promise.all(metricJobs.map((job) => metrics.run(job)));
    expect(metricJobs.map((task) => task.date)).toEqual([
      '2020-01-28',
      '2020-01-27',
      '2020-01-26',
      '2020-01-25',
    ]);
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      ...range,
      completed: 2,
    });
  });

  it('fills a free slot with the missing recent day during a manual cooldown, without repeating yesterday', async () => {
    await service.connect(DELETED_USER_ID, {
      ...dto,
      activities: false,
      metrics: true,
      automatic: true,
    });
    healthResponses();
    const scheduler = new GarminPersonalScheduler(prisma, service, metrics);
    const now = new Date('2020-01-29T12:00:00Z');
    const manual = await metrics.enqueue(DELETED_USER_ID, range);
    expect(manual.queued).toBe(true);
    const [yesterday, cooling] = metricJobs;
    await metrics.run(yesterday);
    client.get.mockRejectedValueOnce(
      new GarminPersonalError('rate_limited', 3600000),
    );
    await expect(metrics.run(cooling)).rejects.toMatchObject({
      code: 'rate_limited',
    });
    const previous = await metrics.status(DELETED_USER_ID);
    expect(previous).toMatchObject({ ...range, completed: 1 });
    const recent = personalMetricsRange('UTC', now, 2);
    expect(await metrics.enqueue(DELETED_USER_ID, recent, 'hourly')).toEqual({
      queued: true,
    });
    expect(await metrics.enqueue(DELETED_USER_ID, recent, 'hourly')).toEqual({
      queued: false,
    });
    await scheduler.recoverWellness();
    expect(await metrics.status(DELETED_USER_ID)).toEqual(previous);
    expect(metricJobs.map((job) => job.date)).toEqual([
      '2020-01-28',
      '2020-01-27',
      '2020-01-26',
    ]);
    await metrics.run(metricJobs[2]);
    expect(metricJobs[3].date).toBe('2020-01-29');
    await metrics.run(metricJobs[3]);
    expect(metricJobs[4].date).toBe('2020-01-25');
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      ...range,
      completed: 2,
    });
    expect(
      client.get.mock.calls.filter(
        ([, path, params]) =>
          path.includes('dailySleep') && params.date === yesterday.date,
      ),
    ).toHaveLength(1);
  });

  it('does not reserve more than two slots when a recent refresh races a manual completion', async () => {
    await service.connect(DELETED_USER_ID, {
      ...dto,
      metrics: true,
      automatic: true,
    });
    healthResponses();
    await metrics.enqueue(DELETED_USER_ID, range);
    const recent = { startDate: '2020-03-01', endDate: '2020-03-02' };
    await Promise.all([
      metrics.run(metricJobs[0]),
      metrics.enqueue(DELETED_USER_ID, recent, 'hourly'),
      metrics.enqueue(DELETED_USER_ID, recent, 'hourly'),
    ]);
    expect(metricJobs).toHaveLength(3);
    await metrics.run(metricJobs[1]);
    // The first free slot can be reserved before the refresh commits.
    // Once the refresh is visible its newest day must take the next slot.
    expect(metricJobs).toHaveLength(4);
    expect([metricJobs[2].date, metricJobs[3].date]).toContain(recent.endDate);
    await metrics.run(metricJobs[2]);
    expect(
      metricJobs
        .map((job) => job.date)
        .filter((date) => date >= recent.startDate),
    ).toEqual([recent.endDate, recent.startDate]);
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      ...range,
      days: 28,
    });
  });

  it('recovers a lost wellness job without repeating completed days or resetting cooldowns', async () => {
    await startHealth();
    const [done, lost] = metricJobs;
    await metrics.run(done);
    client.get.mockRejectedValueOnce(
      new GarminPersonalError('rate_limited', 120000),
    );
    await expect(metrics.run(lost)).rejects.toMatchObject({
      code: 'rate_limited',
    });
    await metrics.recoverPending();
    expect(queue.add).not.toHaveBeenCalled();
    await prisma.garminPersonalMetricDay.updateMany({
      where: { batchId: lost.batchId, status: 'queued' },
      data: { leaseUntil: new Date(Date.now() - 6 * 60000) },
    });
    queue.getJob.mockRejectedValueOnce(new Error('Redis unavailable'));
    await metrics.recoverPending();
    expect(queue.add).not.toHaveBeenCalled();
    await Promise.all([metrics.recoverPending(), metrics.recoverPending()]);
    expect(queue.add).toHaveBeenCalledTimes(1);
    const replacement = queue.add.mock.calls[0][1] as PersonalMetricsJob;
    expect(replacement).toMatchObject({
      date: lost.date,
      batchId: lost.batchId,
      rateLimitRetries: 1,
      dispatch: 2,
    });
    client.get.mockClear();
    await metrics.run(lost);
    expect(client.get).not.toHaveBeenCalled();
    await metrics.run(replacement);
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      ...history,
      status: 'completed',
      completed: 2,
    });
  });

  it('restarts after a lost delivery and fences a worker whose lease expired', async () => {
    queue.addBulk.mockRejectedValueOnce(new Error('Redis unavailable'));
    await startHealth();
    const days = await prisma.garminPersonalMetricDay.findMany({
      orderBy: { date: 'desc' },
    });
    expect(days).toHaveLength(2);
    const stale = new Date(Date.now() - 6 * 60000);
    await prisma.garminPersonalMetricDay.update({
      where: { id: days[0].id },
      data: { status: 'running', leaseId: 'old-worker', leaseUntil: stale },
    });
    await prisma.garminPersonalMetricDay.update({
      where: { id: days[1].id },
      data: { updatedAt: stale, failures: 2 },
    });
    await metrics.recoverPending();
    expect(queue.add).toHaveBeenCalledTimes(2);
    expect(queue.add.mock.calls[1][2]).toMatchObject({ attempts: 1 });
    const recovered = queue.add.mock.calls[0][1] as PersonalMetricsJob;
    client.get.mockClear();
    await metrics.run({ ...recovered, dispatch: 1 });
    expect(client.get).not.toHaveBeenCalled();
    await metrics.run(recovered);
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      completed: 1,
      days: 2,
    });
  });

  it('stops recovering a repeatedly lost job and frees its slot for the next day', async () => {
    await service.connect(DELETED_USER_ID, { ...dto, metrics: true });
    await metrics.enqueue(DELETED_USER_ID, range);
    const first = metricJobs[0];
    await prisma.garminPersonalMetricDay.updateMany({
      where: { batchId: first.batchId, date: new Date(first.date) },
      data: { dispatches: 3, updatedAt: new Date(Date.now() - 6 * 60000) },
    });
    await metrics.recoverPending();
    expect(queue.add).not.toHaveBeenCalled();
    expect(metricJobs.map((task) => task.date)).toEqual([
      '2020-01-28',
      '2020-01-27',
      '2020-01-26',
    ]);
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      failed: 1,
      error: 'unavailable',
    });
  });

  it('imports inclusive historical dates once, preserves manual values and refreshes only Garmin values', async () => {
    await startHealth();
    await prisma.athleteMetric.createMany({
      data: [
        {
          athleteId: 2001,
          type: 'HR_REST',
          date: new Date('2020-01-01'),
          value: 55,
        },
        {
          athleteId: 2001,
          type: 'HRV_LAST_NIGHT_AVG',
          date: new Date('2020-01-01'),
          value: 40,
          source: 'GARMIN',
        },
      ],
    });
    expect(metricJobs.map((v) => v.date)).toEqual(['2020-01-02', '2020-01-01']);
    expect(JSON.stringify(metricJobs)).not.toContain(dto.apiKey);
    // Enqueuing activities changes the connection version, but must not cancel wellness.
    await service.enqueue(DELETED_USER_ID, history);
    for (const task of metricJobs) await metrics.run(task);
    const status = await metrics.status(DELETED_USER_ID);
    expect(status).toMatchObject({
      status: 'completed',
      days: 2,
      completed: 2,
      result: { imported: 26, updated: 1, preserved: 1 },
    });
    const metric = (
      type:
        | 'HR_REST'
        | 'HRV_LAST_NIGHT_AVG'
        | 'SLEEP_DURATION'
        | 'WEIGHT'
        | 'FITNESS_AGE',
    ) =>
      prisma.athleteMetric.findUniqueOrThrow({
        where: {
          athleteId_type_date: {
            athleteId: 2001,
            type,
            date: new Date('2020-01-01'),
          },
        },
      });
    expect((await metric('HR_REST')).value).toBe(55);
    expect((await metric('HRV_LAST_NIGHT_AVG')).value).toBe(51);
    expect((await metric('SLEEP_DURATION')).value).toBe(6.83);
    expect((await metric('WEIGHT')).value).toBe(62.8);
    expect((await metric('FITNESS_AGE')).value).toBe(35);
    const stages = await prisma.athleteMetric.findMany({
      where: {
        athleteId: 2001,
        date: new Date(history.startDate),
        type: {
          in: [
            'SLEEP_DEEP_DURATION',
            'SLEEP_LIGHT_DURATION',
            'SLEEP_REM_DURATION',
          ],
        },
      },
    });
    expect(
      Object.fromEntries(stages.map((row) => [row.type, row.value])),
    ).toEqual({
      SLEEP_DEEP_DURATION: 1.3,
      SLEEP_LIGHT_DURATION: 4.5,
      SLEEP_REM_DURATION: 1.03,
    });
    expect((await metric('SLEEP_DURATION')).source).toBe('GARMIN');
    const count = await prisma.athleteMetric.count();
    for (const task of metricJobs) await metrics.run(task);
    expect(await prisma.athleteMetric.count()).toBe(count);
    await metrics.enqueue(DELETED_USER_ID, history);
    for (const task of metricJobs.slice(2)) await metrics.run(task);
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      result: { imported: 0, updated: 0, preserved: 28 },
    });
    expect(await prisma.athleteMetric.count()).toBe(count);
  });
  it('stores the flat Garmin sleep DTO and exposes pending derived recalculation', async () => {
    await startHealth();
    client.get.mockResolvedValueOnce({
      calendarDate: history.endDate,
      sleepTimeSeconds: 24600,
      deepSleepSeconds: 4680,
      lightSleepSeconds: 16200,
      remSleepSeconds: 3720,
      awakeSleepSeconds: 0,
      sleepScores: { overall: { value: 80 } },
    });
    await metrics.run(metricJobs[0]);
    expect(
      await prisma.athleteMetric.count({
        where: {
          athleteId: 2001,
          date: new Date(history.endDate),
          type: {
            in: [
              'SLEEP_DURATION',
              'SLEEP_DEEP_DURATION',
              'SLEEP_LIGHT_DURATION',
              'SLEEP_REM_DURATION',
              'SLEEP_AWAKE_DURATION',
              'SLEEP_SCORE',
            ],
          },
          source: 'GARMIN',
        },
      }),
    ).toBe(6);
    processing.isTrainingLoadRecalculationPending.mockResolvedValueOnce(true);
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      recalculating: true,
      batchId: metricJobs[0].batchId,
      result: { missing: 0 },
    });
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      recalculating: false,
    });
  });
  it('keeps the import running until derived recalculation has been queued', async () => {
    await startHealth();
    await prisma.athleteMetric.create({
      data: {
        athleteId: 2001,
        type: 'HR_MAX',
        date: new Date(history.startDate),
        value: 180,
      },
    });
    let release: () => void = () => {};
    let started: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    processing.addTrainingLoadRecalcJob.mockImplementationOnce(() => {
      started();
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    });
    const running = metrics.run(metricJobs[0]);
    await ready;
    try {
      expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
        status: 'running',
        completed: 0,
      });
    } finally {
      release();
    }
    await running;
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      completed: 1,
    });
  });
  it('recalculates only when wellness first completes the heart-rate profile', async () => {
    await startHealth();
    await prisma.athleteMetric.create({
      data: {
        athleteId: 2001,
        type: 'HR_MAX',
        date: new Date(history.startDate),
        value: 180,
      },
    });
    await metrics.run(metricJobs[0]);
    expect(processing.addTrainingLoadRecalcJob).toHaveBeenCalledTimes(1);
    await metrics.run(metricJobs[1]);
    await metrics.enqueue(DELETED_USER_ID, history);
    const implementation = client.get.getMockImplementation()!;
    client.get.mockImplementation(async (credentials, path: string, params) =>
      path.includes('dailyHeartRate')
        ? { calendarDate: params.date, restingHeartRate: 49 }
        : implementation(credentials, path, params),
    );
    for (const task of metricJobs.slice(2)) await metrics.run(task);
    expect(processing.addTrainingLoadRecalcJob).toHaveBeenCalledTimes(1);
    expect(
      await prisma.athleteMetric.findFirst({
        where: {
          athleteId: 2001,
          type: 'HR_REST',
          date: new Date(history.startDate),
        },
      }),
    ).toMatchObject({ value: 49 });
  });

  it('does not recalculate without maximum heart rate or when a complete manual profile is preserved', async () => {
    await startHealth();
    await metrics.run(metricJobs[0]);
    expect(processing.addTrainingLoadRecalcJob).not.toHaveBeenCalled();
    await prisma.athleteMetric.createMany({
      data: [
        {
          athleteId: 2001,
          type: 'HR_MAX',
          date: new Date(history.startDate),
          value: 180,
        },
        {
          athleteId: 2001,
          type: 'HR_REST',
          date: new Date(history.startDate),
          value: 55,
        },
      ],
    });
    await metrics.run(metricJobs[1]);
    expect(processing.addTrainingLoadRecalcJob).not.toHaveBeenCalled();
  });

  it('marks a persistently rate-limited day failed when its cooldown budget is exhausted', async () => {
    await startHealth();
    client.get.mockRejectedValueOnce(
      new GarminPersonalError('rate_limited', 120000),
    );
    await expect(
      metrics.run({
        ...metricJobs[0],
        rateLimitRetries: MAX_METRICS_RATE_LIMIT_RETRIES,
      }),
    ).rejects.toMatchObject({ code: 'rate_limited' });
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      failed: 1,
      tasks: [
        expect.anything(),
        expect.objectContaining({ status: 'failed', error: 'rate_limited' }),
      ],
    });
  });

  it('deduplicates daily summary fallbacks against dedicated heart rate and Body Battery data', async () => {
    await startHealth();
    const implementation = client.get.getMockImplementation()!;
    client.get.mockImplementation(async (credentials, path: string, params) => {
      if (path.includes('dailysummaries'))
        return {
          data: [
            {
              calendarDate: params.startDate,
              heartRate: { restingValue: 60 },
              bodyBattery: { chargedValue: 99, drainedValue: 90 },
              movement: { steps: { value: 100 } },
            },
          ],
        };
      return implementation(credentials, path, params);
    });
    await metrics.run(metricJobs[0]);
    const records = await prisma.athleteMetric.findMany({
      where: {
        athleteId: 2001,
        date: new Date(history.endDate),
        type: {
          in: ['HR_REST', 'BODY_BATTERY_CHARGED', 'BODY_BATTERY_DRAINED'],
        },
      },
    });
    expect(records).toHaveLength(3);
    expect(
      Object.fromEntries(records.map((row) => [row.type, row.value])),
    ).toEqual({
      HR_REST: 48,
      BODY_BATTERY_CHARGED: 40,
      BODY_BATTERY_DRAINED: 50,
    });
  });
  it('validates wellness dates against the owner timezone, including dates ahead of UTC', async () => {
    await prisma.user.update({
      where: { userId: DELETED_USER_ID },
      data: { timeZone: 'Pacific/Kiritimati' },
    });
    await service.connect(DELETED_USER_ID, { ...dto, metrics: true });
    const today = personalMetricsRange('Pacific/Kiritimati').endDate;
    const future = new Date(Date.parse(today) + 86400000)
      .toISOString()
      .slice(0, 10);
    expect(
      (
        await send('/metrics/sync', 'POST', {
          startDate: future,
          endDate: future,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send('/metrics/sync', 'POST', {
          startDate: today,
          endDate: today,
        })
      ).status,
    ).toBe(202);
    expect(metricJobs.map((task) => task.date)).toEqual([today]);
  });
  it('coalesces duplicate requests and reports unsupported and malformed daily datasets without inventing zeroes', async () => {
    await startHealth();
    await metrics.enqueue(DELETED_USER_ID, history);
    expect(metricJobs).toHaveLength(2);
    client.get
      .mockRejectedValueOnce(new GarminPersonalError('not_found'))
      .mockResolvedValueOnce({
        restingHeartRate: 48,
        calendarDate: '2019-12-31',
      })
      .mockResolvedValueOnce(null);
    await metrics.run(metricJobs[0]);
    await metrics.run(metricJobs[1]);
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      status: 'partial',
      completed: 2,
      result: { missing: 3, warnings: ['sleep', 'heartRate'] },
    });
    expect(
      await prisma.athleteMetric.count({
        where: { athleteId: 2001, date: new Date('2020-01-01') },
      }),
    ).toBe(14);
    expect(
      await prisma.athleteMetric.count({
        where: { athleteId: 2001, date: new Date('2020-01-02') },
      }),
    ).toBe(8);
  });
  it('keeps rate-limited days queued, resumes idempotently and marks exhausted failures', async () => {
    await startHealth();
    client.get.mockRejectedValueOnce(
      new GarminPersonalError('rate_limited', 120000),
    );
    await expect(metrics.run(metricJobs[0])).rejects.toMatchObject({
      code: 'rate_limited',
      retryAfterMs: 120000,
    });
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      status: 'queued',
      tasks: [
        expect.anything(),
        expect.objectContaining({ status: 'queued', error: 'rate_limited' }),
      ],
    });
    await metrics.run(metricJobs[0]);
    client.get.mockRejectedValueOnce(new GarminPersonalError('unavailable'));
    await expect(metrics.run(metricJobs[1], true)).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      status: 'partial',
      completed: 1,
      failed: 1,
    });
  });
  it('cancels in-flight wellness writes after disconnect without restoring credentials', async () => {
    await startHealth();
    let release: (value: unknown) => void = () => {};
    let started: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    client.get.mockImplementationOnce(() => {
      started();
      return new Promise((resolve) => {
        release = resolve;
      });
    });
    const running = metrics.run(metricJobs[0]);
    await ready;
    await service.disconnect(DELETED_USER_ID);
    release({ dailySleepDTO: { sleepTimeSeconds: 24600 } });
    await expect(running).rejects.toMatchObject({ code: 'cancelled' });
    expect((await connection()).encryptedCredentials).toBeNull();
    expect(
      await prisma.athleteMetric.count({
        where: {
          athleteId: 2001,
          date: { gte: new Date('2020-01-01'), lte: new Date('2020-01-02') },
        },
      }),
    ).toBe(0);
    expect(await metrics.status(DELETED_USER_ID)).toMatchObject({
      status: 'failed',
      failed: 2,
    });
  });

  it('hides the capability and rejects connection routes when disabled', async () => {
    enabled = false;
    const instance = await fetch(origin + '/instance').then((r) => r.json());
    expect(instance.garminPersonalApi).toBe(false);
    for (const [path, method] of [
      ['', 'GET'],
      ['', 'POST'],
      ['', 'PATCH'],
      ['/sync', 'POST'],
      ['/incidents/1/retry', 'POST'],
      ['/metrics', 'GET'],
      ['/metrics/sync', 'POST'],
    ]) {
      const response = await send(
        path,
        method,
        method === 'POST' || method === 'PATCH' ? {} : undefined,
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        message: 'PROVIDER_NOT_CONFIGURED',
      });
    }
    expect(client.authorize).not.toHaveBeenCalled();
    expect(await prisma.garminPersonalConnection.count()).toBe(0);
  });
  it('deletes the stored key even after the feature is disabled', async () => {
    await service.connect(DELETED_USER_ID, dto);
    enabled = false;
    const response = await send('', 'DELETE');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'disconnected' });
    expect((await connection()).encryptedCredentials).toBeNull();
  });
  it('advertises the capability only when enabled', async () => {
    expect(
      (await fetch(origin + '/instance').then((r) => r.json()))
        .garminPersonalApi,
    ).toBe(true);
  });
  it('does not claim work when disabled, even for previously queued jobs', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const job = await enqueueActivity();
    enabled = false;
    await expect(service.run(job, finalAttempt)).resolves.toBeUndefined();
    expect(client.activities).not.toHaveBeenCalled();
    expect((await connection()).leaseId).toBeNull();
  });
  it('defers a held lease without fetching Garmin or changing its owner', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const job = await enqueueActivity();
    const c = await connection();
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: {
        leaseId: 'other-worker',
        leaseUntil: new Date(Date.now() + 60000),
        status: 'running',
      },
    });
    await expect(service.run(job, finalAttempt)).rejects.toBeInstanceOf(
      PersonalActivityLeaseBusy,
    );
    expect(client.activities).not.toHaveBeenCalled();
    expect((await connection()).leaseId).toBe('other-worker');
  });
  it('bounds queued work without a worker, unlocks it, and invalidates a lost Redis job', async () => {
    await service.connect(DELETED_USER_ID, dto);
    await service.enqueue(DELETED_USER_ID, range);
    const job = [...jobs.values()][0].data;
    const c = await connection();
    expect((await service.status(DELETED_USER_ID)).activeUntil).not.toBeNull();
    await expect(
      service.preferences(DELETED_USER_ID, {
        activities: false,
        automatic: false,
      }),
    ).rejects.toThrow('sync_in_progress');
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: { queuedAt: new Date(Date.now() - 6 * 60000) },
    });
    processing.isTrainingLoadRecalculationPending
      .mockReset()
      .mockResolvedValue(false);
    jobs.clear();
    metricJobs.length = 0;
    expect(await service.status(DELETED_USER_ID)).toMatchObject({
      status: 'failed',
      error: 'unavailable',
      activeUntil: null,
    });
    await expect(service.run(job, finalAttempt)).resolves.toBeUndefined();
    expect(client.activities).not.toHaveBeenCalled();
    await service.enqueue(DELETED_USER_ID, range);
    const replacement = [...jobs.values()][0].data;
    expect(replacement.version).toBeGreaterThan(job.version);
    await expect(service.run(replacement, finalAttempt)).resolves.toMatchObject(
      {
        imported: 1,
      },
    );
  });
  it.each(['waiting', 'delayed', 'active'])(
    'unlocks an expired %s Redis job even when it still exists',
    async (state) => {
      await service.connect(DELETED_USER_ID, dto);
      await service.enqueue(DELETED_USER_ID, range);
      const queued = [...jobs.values()][0];
      const c = await connection();
      queued.getState = async () => state;
      await prisma.garminPersonalConnection.update({
        where: { id: c.id },
        data: { queuedAt: new Date(Date.now() - 6 * 60000) },
      });
      expect(await service.status(DELETED_USER_ID)).toMatchObject({
        status: 'queued',
      });
      queued.timestamp = Date.now() - MAX_ACTIVITY_QUEUE_AGE_MS - 1000;
      await prisma.garminPersonalConnection.update({
        where: { id: c.id },
        data: { queuedAt: new Date(Date.now() - 6 * 60000) },
      });
      expect(await service.status(DELETED_USER_ID)).toMatchObject({
        status: 'failed',
        error: 'unavailable',
        activeUntil: null,
      });
      expect((await connection()).version).toBeGreaterThan(queued.data.version);
      expect(jobs.size).toBe(1);
      await expect(
        service.run(queued.data, finalAttempt),
      ).resolves.toBeUndefined();
      expect(client.activities).not.toHaveBeenCalled();
      await expect(
        service.preferences(DELETED_USER_ID, {
          activities: false,
          automatic: false,
        }),
      ).resolves.toMatchObject({
        status: 'idle',
        preferences: { activities: false },
      });
    },
  );

  it('preserves the stale import when Redis cannot confirm its state', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const job = await enqueueActivity();
    const c = await connection();
    const checkpoint = {
      version: job.version,
      ...range,
      nextWindow: 1,
      result: { imported: 1 },
    };
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: {
        queuedAt: new Date(Date.now() - 6 * 60000),
        activityCheckpoint: checkpoint,
      },
    });
    const queued = jobs.get(`personal-${c.id}-${job.version}`)!;
    queue.getJob.mockRejectedValueOnce(new Error('Redis unavailable'));
    expect(await service.status(DELETED_USER_ID)).toMatchObject({
      status: 'queued',
      activeUntil: null,
    });
    const originalGetState = queued.getState;
    queued.getState = async () => {
      throw new Error('Redis unavailable');
    };
    try {
      await expect(
        service.preferences(DELETED_USER_ID, {
          activities: false,
          automatic: false,
        }),
      ).rejects.toThrow('sync_in_progress');
      await expect(service.enqueue(DELETED_USER_ID, range)).resolves.toEqual({
        queued: false,
      });
      expect(queue.add).toHaveBeenCalledTimes(1);
      expect(await connection()).toMatchObject({
        status: 'queued',
        version: job.version,
        activityCheckpoint: checkpoint,
      });
    } finally {
      queued.getState = originalGetState;
    }
    expect(await service.status(DELETED_USER_ID)).toMatchObject({
      status: 'queued',
    });
    expect((await connection()).activityCheckpoint).toEqual(checkpoint);
  });

  it('releases the status request when the queue lookup never answers', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const job = await enqueueActivity();
    const c = await connection();
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: { queuedAt: new Date(Date.now() - 6 * 60000) },
    });
    let finish: (value: typeof queued | undefined) => void = () => {};
    const queued = jobs.get(`personal-${c.id}-${job.version}`);
    queue.getJob.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    try {
      expect(await service.status(DELETED_USER_ID)).toMatchObject({
        status: 'queued',
        activeUntil: null,
      });
      expect((await connection()).version).toBe(job.version);
    } finally {
      finish(queued);
    }
  }, 20000);

  it('does not hold the activity lock during the queue probe or erase a newer heartbeat', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const job = await enqueueActivity();
    const c = await connection();
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: {
        status: 'running',
        leaseId: 'expired-worker',
        leaseUntil: new Date(Date.now() - 1000),
      },
    });
    let begin: () => void = () => {};
    const started = new Promise<void>((resolve) => {
      begin = resolve;
    });
    let finish: (value: undefined) => void = () => {};
    queue.getJob.mockImplementationOnce(() => {
      begin();
      return new Promise((resolve) => {
        finish = resolve;
      });
    });
    const reading = service.status(DELETED_USER_ID);
    await started;
    const leaseUntil = new Date(Date.now() + 60000);
    try {
      await prisma.$transaction(async (tx) => {
        const [result] = await tx.$queryRaw<
          { locked: boolean }[]
        >`SELECT pg_try_advisory_xact_lock(72468, ${c.athleteId}::integer) AS locked`;
        expect(result.locked).toBe(true);
        await tx.garminPersonalConnection.update({
          where: { id: c.id },
          data: { leaseId: 'new-worker', leaseUntil },
        });
      });
    } finally {
      // The stale snapshot's Redis job disappeared, but a new worker now owns it.
      finish(undefined);
    }
    expect(await reading).toMatchObject({
      status: 'running',
      activeUntil: leaseUntil.toISOString(),
    });
    expect(await connection()).toMatchObject({
      version: job.version,
      leaseId: 'new-worker',
    });
  }, 20000);

  it.each(['queued', 'running'] as const)(
    'recovers stale %s directly through PATCH without requiring a status visit',
    async (status) => {
      await service.connect(DELETED_USER_ID, dto);
      const c = await connection();
      await prisma.garminPersonalConnection.update({
        where: { id: c.id },
        data: {
          status,
          queuedAt: new Date(Date.now() - 6 * 60000),
          leaseId: status === 'running' ? 'crashed-worker' : null,
          leaseUntil: status === 'running' ? new Date(Date.now() - 1000) : null,
        },
      });
      const response = await send('', 'PATCH', {
        activities: false,
        automatic: false,
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        status: 'idle',
        activeUntil: null,
        preferences: { activities: false },
      });
      expect((await connection()).version).toBeGreaterThan(c.version);
      expect((await connection()).encryptedCredentials).toBe(
        c.encryptedCredentials,
      );
    },
  );
  it('preserves a live heartbeat when status and preferences are read', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const c = await connection();
    const leaseUntil = new Date(Date.now() + 60000);
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: { status: 'running', leaseId: 'live-worker', leaseUntil },
    });
    expect(await service.status(DELETED_USER_ID)).toMatchObject({
      status: 'running',
      activeUntil: leaseUntil.toISOString(),
    });
    await expect(
      service.preferences(DELETED_USER_ID, {
        activities: false,
        automatic: false,
      }),
    ).rejects.toThrow('sync_in_progress');
    expect((await connection()).version).toBe(c.version);
  });
  it('prevents an expired worker from writing after recovery and a preference change', async () => {
    await service.connect(DELETED_USER_ID, dto);
    let release: (value: Buffer) => void = () => {};
    let started: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    client.download.mockImplementationOnce(() => {
      started();
      return new Promise<Buffer>((resolve) => {
        release = resolve;
      });
    });
    const running = run();
    await ready;
    const c = await connection();
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: { leaseUntil: new Date(Date.now() - 1000) },
    });
    jobs.clear();
    try {
      expect(await service.status(DELETED_USER_ID)).toMatchObject({
        status: 'failed',
        activeUntil: null,
      });
      await service.preferences(DELETED_USER_ID, {
        activities: false,
        automatic: false,
      });
    } finally {
      release(activityZip());
    }
    await expect(running).rejects.toMatchObject({ code: 'key_required' });
    expect(await prisma.garminPersonalItem.count()).toBe(0);
    expect(await service.status(DELETED_USER_ID)).toMatchObject({
      status: 'idle',
      error: null,
      preferences: { activities: false },
    });
  });
  it('requires a replacement key after decryption failure and refuses another queued pull', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const c = await connection();
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: { encryptedCredentials: 'v1:corrupt:credential:value' },
    });
    await expect(run()).rejects.toMatchObject({ code: 'key_required' });
    expect(client.activities).not.toHaveBeenCalled();
    expect(await service.status(DELETED_USER_ID)).toMatchObject({
      status: 'key_required',
      error: 'key_required',
    });
    expect((await connection()).leaseId).toBeNull();
    await expect(service.enqueue(DELETED_USER_ID, range)).rejects.toThrow(
      'key_required',
    );
    await service.connect(DELETED_USER_ID, dto);
    await expect(run()).resolves.toMatchObject({ imported: 1 });
  });
  it('requires authentication, rejects client-selected owners and stores credentials only encrypted', async () => {
    expect((await send('', 'GET', undefined, 0)).status).toBe(401);
    expect((await send('', 'POST', { ...dto, athleteId: 2002 })).status).toBe(
      400,
    );
    expect((await send('', 'POST', dto)).status).toBe(201);
    const stored = await connection();
    expect(stored.encryptedCredentials).not.toContain(dto.apiKey);
    const own = await (await send('')).text();
    expect(own).not.toContain(dto.apiKey);
    expect(own).not.toContain('synthetic-bearer');
    expect(
      await (await send('', 'GET', undefined, COACH_USER_ID)).json(),
    ).toMatchObject({ connected: false });
    expect((await send('/sync', 'POST', range, COACH_USER_ID)).status).toBe(
      400,
    );
    await send('', 'DELETE', undefined, COACH_USER_ID);
    expect((await connection()).encryptedCredentials).toBe(
      stored.encryptedCredentials,
    );
  });
  it('imports a real synthetic FIT once and retries processing after a lost enqueue acknowledgement', async () => {
    await service.connect(DELETED_USER_ID, dto);
    processing.addActivityProcessingJob.mockRejectedValueOnce(
      new Error('Queue unavailable'),
    );
    expect(await run()).toMatchObject({ imported: 1, pending: 1, failed: 0 });
    expect(
      await prisma.garminPersonalImportIncident.findFirstOrThrow(),
    ).toMatchObject({
      stage: 'processing',
      reason: 'processing_pending',
      resolvedAt: null,
    });
    expect(await run()).toMatchObject({ imported: 0, matched: 1, pending: 0 });
    // The FIT out of Garmin's archive, once: the second run matched it
    const fit = extractPersonalFit(activityZip());
    expect(files.keep.mock.calls).toEqual([
      [expect.any(Number), { bytes: fit, format: 'FIT', source: 'GARMIN' }],
    ]);
    expect(
      await prisma.garminPersonalImportIncident.findFirstOrThrow(),
    ).toMatchObject({ occurrences: 1, resolvedAt: expect.any(Date) });
    const records = await prisma.garminPersonalItem.findMany({
      include: { eventActivity: { include: { event: true } } },
    });
    expect(records).toHaveLength(1);
    expect(records[0].eventActivity?.event.athleteId).toBe(2001);
    expect(records[0].eventActivity?.provider).toBe('GARMIN');
    expect(records[0].processingPending).toBe(false);
    expect(client.download).toHaveBeenCalledTimes(1);
  });
  it('announces an activity of the hourly sync like a webhook import, once', async () => {
    await service.connect(DELETED_USER_ID, dto);
    processing.addActivityProcessingJob.mockRejectedValueOnce(
      new Error('Queue unavailable'),
    );
    expect(await run(true)).toMatchObject({ imported: 1, pending: 1 });
    const { eventActivity } = await prisma.garminPersonalItem.findFirstOrThrow({
      include: { eventActivity: true },
    });
    const { eventActivityId, eventId } = eventActivity!;
    expect(processing.addActivityProcessingJob).toHaveBeenLastCalledWith(
      eventActivityId,
      eventId,
      false,
    );
    expect(emitter.emit).toHaveBeenCalledTimes(1);
    expect(emitter.emit).toHaveBeenCalledWith(
      CoachActivityNoticeEvent.SLUG,
      expect.objectContaining({
        payload: {
          eventId,
          kind: 'ACTIVITY',
          deliveryKey: `import:${eventId}`,
        },
      }),
    );
    // The next sync retries the processing as history, without a new notice
    expect(await run(true)).toMatchObject({ matched: 1, pending: 0 });
    expect(processing.addActivityProcessingJob).toHaveBeenLastCalledWith(
      eventActivityId,
      eventId,
      true,
    );
    expect(emitter.emit).toHaveBeenCalledTimes(1);
  });
  it('imports a manual range as history, without notices', async () => {
    await service.connect(DELETED_USER_ID, dto);
    expect(await run()).toMatchObject({ imported: 1 });
    expect(processing.addActivityProcessingJob).toHaveBeenCalledWith(
      expect.any(Number),
      expect.any(Number),
      true,
    );
    expect(emitter.emit).not.toHaveBeenCalled();
  });
  it('isolates receipts and imported activities when two users supply the same Garmin activity ID', async () => {
    await service.connect(DELETED_USER_ID, dto);
    await service.connect(COACH_USER_ID, dto);
    await run();
    await service.run(
      await enqueueActivity(false, COACH_USER_ID),
      finalAttempt,
    );
    const receipts = await prisma.garminPersonalItem.findMany({
      include: { eventActivity: { include: { event: true } } },
    });
    expect(receipts).toHaveLength(2);
    expect(new Set(receipts.map((v) => v.eventActivity?.externalId)).size).toBe(
      2,
    );
    expect(
      receipts.map((v) => v.eventActivity?.event.athleteId).sort(),
    ).toEqual([2001, 2002]);
  });

  it('does not restore an activity deleted locally', async () => {
    await service.connect(DELETED_USER_ID, dto);
    await run();
    const item = await prisma.garminPersonalItem.findFirstOrThrow();
    await prisma.eventActivity.delete({
      where: { eventActivityId: item.eventActivityId! },
    });
    expect(await run()).toMatchObject({ imported: 0, matched: 1 });
    expect(
      (await prisma.garminPersonalItem.findFirstOrThrow()).eventActivityId,
    ).toBeNull();
  });
  it('keeps concurrent sync attempts from creating duplicate activities', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const job = await enqueueActivity();
    const outcomes = await Promise.allSettled([
      service.run(job, finalAttempt),
      service.run(job, finalAttempt),
    ]);
    expect(outcomes.some((v) => v.status === 'fulfilled')).toBe(true);
    expect(await prisma.garminPersonalItem.count()).toBe(1);
  });
  it.each([
    ['multisport', 'activity', 'FIT_MULTISPORT_UNSUPPORTED'],
    ['cycling', 'course', 'FIT_NOT_ACTIVITY'],
  ])(
    'retains unsupported %s/%s files without re-downloading or counting them as matched',
    async (sport, fileType, reason) => {
      client.download.mockResolvedValue(activityZip(sport, fileType));
      await service.connect(DELETED_USER_ID, dto);
      expect(await run()).toMatchObject({
        imported: 0,
        matched: 0,
        failed: 0,
        skipped: 1,
      });
      expect(await run()).toMatchObject({
        imported: 0,
        matched: 0,
        failed: 0,
        skipped: 1,
      });
      expect(client.download).toHaveBeenCalledTimes(1);
      const item = await prisma.garminPersonalItem.findFirstOrThrow();
      expect(item).toMatchObject({
        skipReason: reason,
        eventActivityId: null,
        needsReview: false,
        processingPending: false,
      });
      expect((await connection()).status).toBe('completed');
      const incident =
        await prisma.garminPersonalImportIncident.findFirstOrThrow();
      expect(incident).toMatchObject({
        stage: 'parse',
        reason: reason.toLowerCase(),
        occurrences: 1,
        resolvedAt: null,
      });
      expect(
        (await send(`/incidents/${incident.id}/retry`, 'POST')).status,
      ).toBe(400);
    },
  );
  it('leaves out the sports of its filter until the filter changes, deleting nothing', async () => {
    await service.connect(DELETED_USER_ID, {
      ...dto,
      excludedSports: [SPORT_TYPE.CYCLING],
    });
    expect(await run()).toMatchObject({ imported: 0, filtered: 1, skipped: 0 });
    expect(await personalActivities()).toBe(0);
    // The receipt keeps the next sync from downloading it again
    expect(await run()).toMatchObject({ imported: 0, filtered: 1 });
    expect(client.download).toHaveBeenCalledTimes(1);
    expect(await prisma.garminPersonalImportIncident.count()).toBe(0);

    // Changing another preference keeps the receipt
    const kept = await service.preferences(DELETED_USER_ID, {
      activities: true,
      automatic: true,
      excludedSports: [SPORT_TYPE.CYCLING],
    });
    expect(kept.preferences.excludedSports).toEqual([SPORT_TYPE.CYCLING]);
    expect(await run()).toMatchObject({ filtered: 1 });
    expect(client.download).toHaveBeenCalledTimes(1);

    // Taken off the filter, the ride comes in with the next sync
    await service.preferences(DELETED_USER_ID, {
      activities: true,
      automatic: true,
      excludedSports: [],
    });
    expect(await run()).toMatchObject({ imported: 1, filtered: 0 });
    expect(await personalActivities()).toBe(1);

    // Excluded again, what was imported stays
    await service.preferences(DELETED_USER_ID, {
      activities: true,
      automatic: true,
      excludedSports: [SPORT_TYPE.CYCLING],
    });
    expect(await run()).toMatchObject({ matched: 1, filtered: 0 });
    expect(await personalActivities()).toBe(1);
  });
  it.each([
    ['an old', '2020-01-02T09:00:00Z'],
    ['a recent', new Date(Date.now() - 86400000).toISOString()],
  ])(
    'quarantines %s invalid recording only for the current FIT rules',
    async (_, startTime) => {
      await service.connect(DELETED_USER_ID, dto);
      client.download.mockResolvedValueOnce(
        activityZip('cycling', 'activity', startTime, 8 * 86400),
      );
      expect(await run()).toMatchObject({ failed: 1, imported: 0 });
      const incident =
        await prisma.garminPersonalImportIncident.findFirstOrThrow();
      expect(incident).toMatchObject({ reason: 'fit_invalid', occurrences: 1 });
      expect(incident.quarantineVersion).toBeGreaterThan(0);
      expect(await (await send('/incidents')).json()).toMatchObject({
        incidents: [{ quarantined: true, retryable: false }],
      });
      expect(await run()).toMatchObject({ failed: 1, imported: 0 });
      expect(client.download).toHaveBeenCalledTimes(1);
      expect(
        await prisma.garminPersonalImportIncident.findFirstOrThrow(),
      ).toEqual(incident);
      expect(await prisma.garminPersonalItem.count()).toBe(0);

      // A later parser version can reconsider the same provider ID.
      await prisma.garminPersonalImportIncident.update({
        where: { id: incident.id },
        data: { quarantineVersion: incident.quarantineVersion! - 1 },
      });
      expect(await run()).toMatchObject({ failed: 0, imported: 1 });
      expect(client.download).toHaveBeenCalledTimes(2);
      expect(await personalActivities()).toBe(1);
      expect(await (await send('/incidents')).json()).toMatchObject({
        incidents: [{ quarantined: false, resolvedAt: expect.any(String) }],
      });
    },
  );

  it('keeps clock-dependent validation errors retryable', async () => {
    await service.connect(DELETED_USER_ID, dto);
    client.download.mockResolvedValueOnce(
      activityZip(
        'cycling',
        'activity',
        new Date(Date.now() + 3600000).toISOString(),
      ),
    );
    expect(await run()).toMatchObject({ failed: 1 });
    expect(
      await prisma.garminPersonalImportIncident.findFirstOrThrow(),
    ).toMatchObject({
      reason: 'fit_invalid',
      quarantineVersion: null,
    });
    expect(await run()).toMatchObject({ imported: 1 });
    expect(client.download).toHaveBeenCalledTimes(2);
  });

  it('persists sanitized per-activity incidents across imports and resolves them when a later import succeeds', async () => {
    await service.connect(DELETED_USER_ID, dto);
    client.download
      .mockResolvedValueOnce(Buffer.from('truncated archive'))
      .mockResolvedValueOnce(Buffer.from('truncated archive'))
      .mockResolvedValue(activityZip());
    expect(await run()).toMatchObject({ failed: 1, imported: 0 });
    const first = await prisma.garminPersonalImportIncident.findFirstOrThrow();
    expect(first).toMatchObject({
      externalId: '987654',
      stage: 'parse',
      reason: 'invalid_response',
      quarantineVersion: null,
      occurrences: 1,
      resolvedAt: null,
    });
    expect(await run()).toMatchObject({ failed: 1 });
    expect(await prisma.garminPersonalImportIncident.count()).toBe(1);
    const second = await prisma.garminPersonalImportIncident.findFirstOrThrow();
    expect(second).toMatchObject({
      id: first.id,
      firstSeenAt: first.firstSeenAt,
      occurrences: 2,
      resolvedAt: null,
    });
    const response = await send('/incidents?page=1');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      total: 1,
      pageSize: 25,
      incidents: [
        {
          id: first.id,
          externalId: '987654',
          name: 'Synthetic ride',
          windowStart: range.startDate,
          windowEnd: range.endDate,
          stage: 'parse',
          reason: 'invalid_response',
          retryable: true,
          occurrences: 2,
          resolvedAt: null,
        },
      ],
    });
    expect((await send('/incidents?page=0')).status).toBe(400);
    expect((await send('/incidents', 'GET', undefined, 0)).status).toBe(401);
    expect(
      await (await send('/incidents', 'GET', undefined, COACH_USER_ID)).json(),
    ).toMatchObject({ total: 0, incidents: [] });
    expect(await run()).toMatchObject({ imported: 1, failed: 0 });
    const resolved =
      await prisma.garminPersonalImportIncident.findFirstOrThrow();
    expect(resolved).toMatchObject({
      id: first.id,
      occurrences: 2,
      resolvedAt: expect.any(Date),
    });
    // Reimporting an existing receipt must not create a second incidence or change its resolution.
    await run();
    expect(
      await prisma.garminPersonalImportIncident.findFirstOrThrow(),
    ).toEqual(resolved);
    const chunks: string[] = [];
    await new AccountExportService(prisma).export(
      DELETED_USER_ID,
      { write: (v) => chunks.push(v), end: () => {} },
      { includeStreams: false },
    );
    const exported = JSON.parse(chunks.join(''));
    expect(exported.athlete.garminPersonalConnection.incidents).toMatchObject([
      { externalId: '987654', reason: 'invalid_response', occurrences: 2 },
    ]);
    await service.disconnect(DELETED_USER_ID);
    expect(await (await send('/incidents')).json()).toMatchObject({ total: 1 });
    await new AccountDeletionService(prisma, {
      cancelSubscriptionNow: jest.fn(),
    } as never).deleteAccount(DELETED_USER_ID);
    expect(await prisma.garminPersonalImportIncident.count()).toBe(0);
  });

  it('records transient download failures without retaining exception text or changing retry behavior', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const privateText = 'secret-response-payload';
    client.download.mockRejectedValueOnce(new Error(privateText));
    expect(await run()).toMatchObject({ failed: 1, imported: 0 });
    const row = await prisma.garminPersonalImportIncident.findFirstOrThrow();
    expect(row).toMatchObject({ stage: 'download', reason: 'download_failed' });
    const response = await (await send('/incidents')).text();
    expect(response).not.toContain(privateText);
    expect(response).not.toContain(dto.apiKey);
    client.download.mockRejectedValueOnce(
      new GarminPersonalError('unavailable'),
    );
    await expect(run()).rejects.toMatchObject({ code: 'unavailable' });
    expect(
      await prisma.garminPersonalImportIncident.findFirstOrThrow(),
    ).toMatchObject({
      id: row.id,
      stage: 'download',
      reason: 'unavailable',
      occurrences: 2,
    });
    expect(await run()).toMatchObject({ imported: 1 });
  });

  it('keeps malformed/truncated archives retryable without a permanent receipt', async () => {
    await service.connect(DELETED_USER_ID, dto);
    client.download
      .mockResolvedValueOnce(Buffer.from('truncated ZIP'))
      .mockResolvedValue(activityZip());
    expect(await run()).toMatchObject({ imported: 0, failed: 1, skipped: 0 });
    expect(await prisma.garminPersonalItem.count()).toBe(0);
    expect(await run()).toMatchObject({ imported: 1, failed: 0, skipped: 0 });
    expect(client.download).toHaveBeenCalledTimes(2);
  });
  it('retries just the selected incident, with ownership checks and no range search', async () => {
    await service.connect(DELETED_USER_ID, dto);
    await service.connect(COACH_USER_ID, dto);
    client.activities.mockResolvedValue([
      { activityId: '111' },
      { activityId: '222' },
    ]);
    client.download.mockRejectedValue(new GarminPersonalError('access_denied'));
    expect(await run()).toMatchObject({ failed: 2 });
    const target = await prisma.garminPersonalImportIncident.findFirstOrThrow({
      where: { externalId: '222' },
    });
    const path = `/incidents/${target.id}/retry`;
    expect((await send(path, 'POST', undefined, COACH_USER_ID)).status).toBe(
      404,
    );
    expect((await send(path, 'POST', undefined, 0)).status).toBe(401);
    expect((await send('/incidents/bad/retry', 'POST')).status).toBe(400);
    expect((await send(path, 'POST')).status).toBe(202);
    expect(await (await send(path, 'POST')).json()).toEqual({ queued: false });
    const c = await connection();
    const job = jobs.get(`personal-${c.id}-${c.version}`)!.data;
    expect(job).toMatchObject({ retryIncidentId: target.id, automatic: false });
    expect(JSON.stringify(job)).not.toContain(dto.apiKey);
    client.activities.mockClear();
    client.download.mockClear().mockResolvedValue(activityZip());
    expect(await service.run(job, finalAttempt)).toMatchObject({
      imported: 1,
      failed: 0,
    });
    expect(client.activities).not.toHaveBeenCalled();
    expect(client.download).toHaveBeenCalledTimes(1);
    expect(client.download).toHaveBeenCalledWith(expect.anything(), '222');
    expect(await personalActivities()).toBe(1);
    expect(
      await prisma.garminPersonalImportIncident.findUniqueOrThrow({
        where: { id: target.id },
      }),
    ).toMatchObject({ resolvedAt: expect.any(Date) });
    expect(
      await prisma.garminPersonalImportIncident.count({
        where: { resolvedAt: null },
      }),
    ).toBe(1);
    expect((await send(path, 'POST')).status).toBe(400);
  });

  it('retries pending processing without downloading a second FIT', async () => {
    await service.connect(DELETED_USER_ID, dto);
    processing.addActivityProcessingJob.mockRejectedValueOnce(
      new Error('Queue unavailable'),
    );
    expect(await run()).toMatchObject({ imported: 1, pending: 1 });
    const target = await prisma.garminPersonalImportIncident.findFirstOrThrow();
    expect(await service.retryIncident(DELETED_USER_ID, target.id)).toEqual({
      queued: true,
    });
    const c = await connection();
    const job = jobs.get(`personal-${c.id}-${c.version}`)!.data;
    expect(await service.run(job, finalAttempt)).toMatchObject({
      matched: 1,
      pending: 0,
    });
    expect(client.activities).toHaveBeenCalledTimes(1);
    expect(client.download).toHaveBeenCalledTimes(1);
    expect(processing.addActivityProcessingJob).toHaveBeenCalledTimes(2);
    expect(await personalActivities()).toBe(1);
  });

  it('keeps transient download failures retryable without a permanent receipt', async () => {
    await service.connect(DELETED_USER_ID, dto);
    client.download.mockRejectedValueOnce(
      new GarminPersonalError('unavailable'),
    );
    await expect(run()).rejects.toMatchObject({ code: 'unavailable' });
    expect(await prisma.garminPersonalItem.count()).toBe(0);
    expect(await run()).toMatchObject({ imported: 1 });
  });
  it('continues after a download access denial and permits a later successful retry without replacing the key', async () => {
    await service.connect(DELETED_USER_ID, dto);
    client.activities.mockResolvedValue([
      { activityId: 'denied' },
      { activityId: 'allowed' },
    ]);
    client.download.mockRejectedValueOnce(
      new GarminPersonalError('access_denied'),
    );
    expect(await run()).toMatchObject({ imported: 1, failed: 1, skipped: 0 });
    expect((await connection()).status).toBe('partial');
    expect((await connection()).error).toBeNull();
    expect(
      await prisma.garminPersonalItem.findFirst({
        where: { externalId: 'denied' },
      }),
    ).toBeNull();
    expect(await run()).toMatchObject({ matched: 2, failed: 0 });
    expect(client.authorize).toHaveBeenCalledTimes(1);
    expect(client.download).toHaveBeenCalledTimes(3);
  });
  it('allows an activity write to take longer than the default five-second transaction', async () => {
    await service.connect(DELETED_USER_ID, dto);
    await prisma.$executeRawUnsafe(
      `CREATE FUNCTION test_slow_personal_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(5.2); RETURN NEW; END $$`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER test_slow_personal_insert BEFORE INSERT ON event_activity FOR EACH ROW EXECUTE FUNCTION test_slow_personal_insert()`,
    );
    try {
      expect(await run()).toMatchObject({ imported: 1, failed: 0 });
    } finally {
      await prisma.$executeRawUnsafe(
        'DROP TRIGGER test_slow_personal_insert ON event_activity',
      );
      await prisma.$executeRawUnsafe(
        'DROP FUNCTION test_slow_personal_insert()',
      );
    }
  }, 20000);
  it('rejects preference changes during an active import without aborting it', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const job = await enqueueActivity();
    const original = await connection();
    let release: (value: Buffer) => void = () => {};
    let started: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    client.download.mockImplementationOnce(() => {
      started();
      return new Promise<Buffer>((resolve) => {
        release = resolve;
      });
    });
    const running = service.run(job, finalAttempt);
    await ready;
    try {
      const response = await send('', 'PATCH', {
        activities: false,
        automatic: false,
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        message: 'sync_in_progress',
      });
      expect((await connection()).version).toBe(original.version);
    } finally {
      release(activityZip());
    }
    await expect(running).resolves.toMatchObject({ imported: 1 });
    await expect(
      service.preferences(DELETED_USER_ID, {
        activities: false,
        automatic: false,
      }),
    ).resolves.toMatchObject({ preferences: { activities: false } });
  });
  it('matches an existing Strava recording without changing edits or training links', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const activity = await prisma.eventActivity.findUniqueOrThrow({
      where: { eventActivityId: 3501 },
    });
    await prisma.event.update({
      where: { eventId: activity.eventId },
      data: {
        name: 'My edited ride',
        startDate: new Date('2020-01-02T09:00:00Z'),
        endDate: new Date('2020-01-02T09:00:02Z'),
      },
    });
    await prisma.eventActivity.update({
      where: { eventActivityId: 3501 },
      data: {
        provider: 'STRAVA',
        sport: 'CYCLING',
        distance: 6,
        movingTime: 2,
      },
    });
    expect(await run()).toMatchObject({ imported: 0, matched: 1 });
    expect(
      (
        await prisma.event.findUniqueOrThrow({
          where: { eventId: activity.eventId },
        })
      ).name,
    ).toBe('My edited ride');
    expect(
      (
        await prisma.eventTraining.findUniqueOrThrow({
          where: { eventTrainingId: 3101 },
        })
      ).relatedActivityId,
    ).toBe(3501);
    expect(
      (await prisma.garminPersonalItem.findFirstOrThrow()).eventActivityId,
    ).toBe(3501);
  });
  it('does not guess when an overlapping activity is incompatible', async () => {
    await service.connect(DELETED_USER_ID, dto);
    await prisma.event.update({
      where: { eventId: 3002 },
      data: {
        startDate: new Date('2020-01-02T09:00:00Z'),
        endDate: new Date('2020-01-02T10:00:00Z'),
      },
    });
    expect(await run()).toMatchObject({ imported: 0, needsReview: 1 });
    expect((await connection()).status).toBe('partial');
    expect(
      await prisma.garminPersonalImportIncident.findFirstOrThrow(),
    ).toMatchObject({
      stage: 'matching',
      reason: 'matching_review',
      resolvedAt: null,
    });
  });
  it('stops in-flight imports after disconnect and deletes the key', async () => {
    await service.connect(DELETED_USER_ID, dto);
    let release: (value: Buffer) => void = () => {};
    let started: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    client.download.mockImplementationOnce(() => {
      started();
      return new Promise<Buffer>((resolve) => {
        release = resolve;
      });
    });
    const running = run();
    await ready;
    await service.disconnect(DELETED_USER_ID);
    release(activityZip());
    await expect(running).rejects.toMatchObject({ code: 'key_required' });
    expect(await prisma.garminPersonalItem.count()).toBe(0);
    expect(await prisma.garminPersonalImportIncident.count()).toBe(0);
    expect(await service.status(DELETED_USER_ID)).toMatchObject({
      connected: false,
      status: 'disconnected',
    });
  });
  it('replaces an expired token and retries a revoked bearer only once', async () => {
    client.authorize
      .mockResolvedValueOnce({
        apiKey: dto.apiKey,
        token: 'expired-soon',
        expiresAt: 1,
      })
      .mockResolvedValue({
        apiKey: dto.apiKey,
        token: 'renewed',
        expiresAt: Date.now() + 86400000,
      });
    await service.connect(DELETED_USER_ID, dto);
    client.activities
      .mockRejectedValueOnce(new GarminPersonalError('key_required'))
      .mockResolvedValue([]);
    await run();
    expect(client.authorize).toHaveBeenCalledTimes(3);
    expect(client.activities).toHaveBeenCalledTimes(2);
  });
  it('keeps credentials out of exports and cascades personal connection state on account deletion', async () => {
    await service.connect(DELETED_USER_ID, dto);
    await run();
    const chunks: string[] = [];
    await new AccountExportService(prisma).export(
      DELETED_USER_ID,
      { write: (v) => chunks.push(v), end: () => {} },
      { includeStreams: false },
    );
    const exported = chunks.join('');
    expect(exported).not.toContain(dto.apiKey);
    expect(exported).not.toContain('synthetic-bearer');
    expect(exported).not.toContain('encryptedCredentials');
    expect(
      JSON.parse(exported).athlete.garminPersonalConnection.activities,
    ).toBe(true);
    await new AccountDeletionService(prisma, {
      cancelSubscriptionNow: jest.fn(),
    } as never).deleteAccount(DELETED_USER_ID);
    expect(await prisma.garminPersonalConnection.count()).toBe(0);
    expect(await prisma.garminPersonalItem.count()).toBe(0);
    expect(await prisma.garminPersonalMetricDay.count()).toBe(0);
    expect(
      await prisma.user.findUnique({ where: { userId: COACH_USER_ID } }),
    ).not.toBeNull();
  });
  it('validates date windows and coalesces repeated sync requests without key material in the queue', async () => {
    await service.connect(DELETED_USER_ID, dto);
    expect(
      (
        await send('/sync', 'POST', {
          startDate: '2018-01-01',
          endDate: '2020-02-28',
        })
      ).status,
    ).toBe(400);
    await service.enqueue(DELETED_USER_ID, range);
    await service.enqueue(DELETED_USER_ID, range);
    expect(queue.add).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([...jobs.values()])).not.toContain(dto.apiKey);
    await expect(
      service.preferences(DELETED_USER_ID, {
        activities: false,
        automatic: false,
      }),
    ).rejects.toThrow('sync_in_progress');
    await run();
    await service.preferences(DELETED_USER_ID, {
      activities: false,
      automatic: false,
    });
    expect((await send('/sync', 'POST', range)).status).toBe(400);
  });
  it('accepts a full year of history and rejects one day more', async () => {
    await service.connect(DELETED_USER_ID, dto);
    expect(
      (
        await send('/sync', 'POST', {
          startDate: '2019-01-01',
          endDate: '2020-01-02',
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await send('/sync', 'POST', {
          startDate: '2019-01-01',
          endDate: '2020-01-01',
        })
      ).status,
    ).toBe(202);
  });
  it('imports the newest manual window first and covers the entire range', async () => {
    await service.connect(DELETED_USER_ID, dto);
    client.activities.mockImplementation(
      async (
        _credentials: unknown,
        startDate: string,
        _endDate: string,
        start: number,
      ) => {
        if (start !== 0) return [];
        const activityId = {
          '2020-01-01': '111',
          '2020-01-15': '222',
          '2020-02-12': '333',
        }[startDate];
        return activityId
          ? [{ activityId, activityName: `Ride ${activityId}` }]
          : [];
      },
    );
    const starts: Record<string, string> = {
      '111': '2020-01-05T09:00:00Z',
      '222': '2020-02-01T09:00:00Z',
      '333': '2020-03-01T09:00:00Z',
    };
    client.download.mockImplementation(
      async (_credentials: unknown, activityId: string) =>
        activityZip('cycling', 'activity', starts[activityId]),
    );
    const result = await service.run(
      await enqueueActivity(false, DELETED_USER_ID, {
        startDate: '2020-01-01',
        endDate: '2020-03-10',
      }),
      finalAttempt,
    );
    expect(result).toMatchObject({ imported: 3, truncated: false });
    const calls = client.activities.mock.calls as Array<
      [unknown, string, string, number]
    >;
    expect(calls.map((call) => [call[1], call[2]])).toEqual([
      ['2020-02-12', '2020-03-10'],
      ['2020-01-15', '2020-02-11'],
      ['2020-01-01', '2020-01-14'],
    ]);
    expect((await connection()).status).toBe('completed');
  });

  it('resumes a pre-upgrade job using its original window boundaries', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const history = { startDate: '2020-01-01', endDate: '2020-03-10' };
    const job = await enqueueActivity(false, DELETED_USER_ID, history);
    // Old BullMQ payloads had no order field and counted from January 1.
    delete job.windowOrder;
    const c = await connection();
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: {
        activityCheckpoint: {
          version: job.version,
          ...history,
          nextWindow: 1,
          result: {
            imported: 1,
            matched: 0,
            skipped: 0,
            filtered: 0,
            needsReview: 0,
            failed: 0,
            pending: 0,
            truncated: false,
          },
        },
      },
    });
    client.activities.mockResolvedValue([]);
    await expect(service.run(job, finalAttempt)).resolves.toMatchObject({
      imported: 1,
    });
    expect(
      client.activities.mock.calls.map((call) => call.slice(1, 3)),
    ).toEqual([
      ['2020-01-29', '2020-02-25'],
      ['2020-02-26', '2020-03-10'],
    ]);
    expect((await connection()).activityCheckpoint).toBeNull();
  });

  it('fails a cooldown beyond the original job deadline and unlocks preferences', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const history = { startDate: '2020-01-01', endDate: '2020-02-25' };
    const job = await enqueueActivity(false, DELETED_USER_ID, history);
    const stored = [...jobs.values()][0];
    stored.timestamp = Date.now() - 5 * 60 * 60000;
    const deadline = stored.timestamp + MAX_ACTIVITY_QUEUE_AGE_MS;
    const attempt = {
      ...finalAttempt,
      finalAttempt: false,
      retryDeadline: deadline,
    };
    client.activities
      .mockResolvedValueOnce([{ activityId: '111' }])
      .mockRejectedValueOnce(new GarminPersonalError('rate_limited', 900000));
    await expect(service.run(job, attempt)).rejects.toMatchObject({
      code: 'rate_limited',
    });
    const waiting = await connection();
    expect(waiting.status).toBe('queued');
    expect(waiting.activityCheckpoint).toMatchObject({
      nextWindow: 1,
      result: { imported: 1 },
    });
    await prisma.garminPersonalConnection.update({
      where: { id: waiting.id },
      data: { queuedAt: new Date(Date.now() - 1000) },
    });
    // Each individual cooldown is within six hours, but another wait would
    // run beyond the original job's six-hour horizon.
    client.activities.mockRejectedValueOnce(
      new GarminPersonalError('rate_limited', 90 * 60000),
    );
    await expect(
      service.run({ ...job, rateLimitRetries: 1 }, attempt),
    ).rejects.toBeInstanceOf(PersonalActivityRetryExpired);
    expect(await connection()).toMatchObject({
      status: 'failed',
      error: 'rate_limited',
      queuedAt: null,
      leaseId: null,
      activityCheckpoint: { nextWindow: 1, result: { imported: 1 } },
      result: { imported: 1 },
    });
    expect(await personalActivities()).toBe(1);
    const calls = client.activities.mock.calls.length;
    await expect(service.run(job, attempt)).resolves.toBeUndefined();
    expect(client.activities).toHaveBeenCalledTimes(calls);
    await expect(
      service.preferences(DELETED_USER_ID, {
        activities: true,
        automatic: false,
      }),
    ).resolves.toMatchObject({ status: 'idle' });
  });

  it('stops expired queued work before another provider request', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const job = await enqueueActivity();
    await expect(
      service.run(job, { ...finalAttempt, retryDeadline: Date.now() - 1 }),
    ).rejects.toBeInstanceOf(PersonalActivityRetryExpired);
    expect(client.activities).not.toHaveBeenCalled();
    expect(await connection()).toMatchObject({
      status: 'failed',
      error: 'unavailable',
      queuedAt: null,
    });
  });

  it('stops expired work with a stale lease even when the queue status lookup fails', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const job = await enqueueActivity();
    const c = await connection();
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: {
        status: 'running',
        leaseId: 'expired-worker',
        leaseUntil: new Date(Date.now() - 1000),
      },
    });
    queue.getJob.mockRejectedValueOnce(new Error('Redis unavailable'));
    await expect(
      service.run(job, { ...finalAttempt, retryDeadline: Date.now() - 1 }),
    ).rejects.toBeInstanceOf(PersonalActivityRetryExpired);
    expect(client.activities).not.toHaveBeenCalled();
    expect(await connection()).toMatchObject({
      status: 'failed',
      leaseId: null,
      leaseUntil: null,
      version: job.version + 1,
    });
  });

  it('does not expire a competing live activity lease or a newer version', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const job = await enqueueActivity();
    const c = await connection();
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: {
        status: 'running',
        leaseId: 'live-worker',
        leaseUntil: new Date(Date.now() + 60000),
      },
    });
    await service.expireActivityRetry(job, 'unavailable');
    expect(await connection()).toMatchObject({
      status: 'running',
      leaseId: 'live-worker',
      version: job.version,
    });
    await prisma.garminPersonalConnection.update({
      where: { id: c.id },
      data: {
        status: 'queued',
        version: { increment: 1 },
        leaseId: null,
        leaseUntil: null,
      },
    });
    await service.expireActivityRetry(job, 'unavailable');
    expect(await connection()).toMatchObject({
      status: 'queued',
      version: job.version + 1,
    });
  });

  it('reports an unqueued range over HTTP without changing the active import', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const first = await send('/sync', 'POST', range);
    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({ queued: true });
    const before = await connection();
    const otherRange = { startDate: '2020-02-01', endDate: '2020-02-28' };
    const second = await send('/sync', 'POST', otherRange);
    expect(second.status).toBe(202);
    expect(await second.json()).toEqual({ queued: false });
    expect(await connection()).toMatchObject({
      status: 'queued',
      version: before.version,
      queuedAt: before.queuedAt,
    });
    expect(queue.add).toHaveBeenCalledTimes(1);
    expect([...jobs.values()][0].data).toMatchObject(range);
  });

  it('resumes after a cooldown without searching a completed window again', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const history = { startDate: '2020-01-01', endDate: '2020-02-25' };
    await service.enqueue(DELETED_USER_ID, history);
    const job = [...jobs.values()][0].data;
    const attempt = {
      ...finalAttempt,
      finalAttempt: false,
    };
    client.activities
      .mockResolvedValueOnce([{ activityId: '111' }])
      .mockRejectedValueOnce(new GarminPersonalError('rate_limited', 900000))
      .mockResolvedValueOnce([{ activityId: '222' }]);
    client.download
      .mockResolvedValueOnce(
        activityZip('cycling', 'activity', '2020-02-01T09:00:00Z'),
      )
      .mockResolvedValueOnce(
        activityZip('cycling', 'activity', '2020-01-05T09:00:00Z'),
      );

    await expect(service.run(job, attempt)).rejects.toMatchObject({
      code: 'rate_limited',
      retryAfterMs: 900000,
    });
    const waiting = await connection();
    expect(waiting).toMatchObject({
      version: job.version,
      status: 'queued',
      error: 'rate_limited',
      activityCheckpoint: {
        version: job.version,
        ...history,
        nextWindow: 1,
        result: { imported: 1 },
      },
    });
    expect(waiting.queuedAt!.getTime()).toBeGreaterThan(Date.now() + 800000);
    await service.enqueue(DELETED_USER_ID, history, true);
    expect(queue.add).toHaveBeenCalledTimes(1);
    await expect(service.run(job, attempt)).rejects.toBeInstanceOf(
      PersonalActivityLeaseBusy,
    );
    expect(client.activities).toHaveBeenCalledTimes(2);

    await prisma.garminPersonalConnection.update({
      where: { id: waiting.id },
      data: { queuedAt: new Date(Date.now() - 1000) },
    });
    await expect(
      service.run({ ...job, rateLimitRetries: 1 }, attempt),
    ).resolves.toMatchObject({
      imported: 2,
      matched: 0,
      failed: 0,
    });
    expect(client.activities.mock.calls.map((call) => call[1])).toEqual([
      '2020-01-29',
      '2020-01-01',
      '2020-01-01',
    ]);
    expect(await personalActivities()).toBe(2);
    expect(await connection()).toMatchObject({
      status: 'completed',
      activityCheckpoint: null,
    });

    // Redis can redeliver a completed job if its acknowledgement was lost.
    await expect(service.run(job, attempt)).resolves.toMatchObject({
      imported: 2,
    });
    expect(client.activities).toHaveBeenCalledTimes(3);
  });

  it('resumes a retained job after its worker lease expires and fences late writes', async () => {
    await service.connect(DELETED_USER_ID, dto);
    const history = { startDate: '2020-01-01', endDate: '2020-02-25' };
    await service.enqueue(DELETED_USER_ID, history);
    const job = [...jobs.values()][0].data;
    const attempt = {
      ...finalAttempt,
      finalAttempt: false,
    };
    let release!: (value: { activityId: string }[]) => void;
    let started!: () => void;
    const interrupted = new Promise<void>((resolve) => {
      started = resolve;
    });
    client.activities
      .mockResolvedValueOnce([{ activityId: '111' }])
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
            started();
          }),
      )
      .mockResolvedValueOnce([{ activityId: '222' }]);
    client.download
      .mockResolvedValueOnce(
        activityZip('cycling', 'activity', '2020-02-01T09:00:00Z'),
      )
      .mockResolvedValueOnce(
        activityZip('cycling', 'activity', '2020-01-05T09:00:00Z'),
      );

    const abandoned = service.run(job, attempt);
    const abandonedResult = expect(abandoned).rejects.toMatchObject({
      code: 'key_required',
    });
    await interrupted;
    try {
      const c = await connection();
      expect(c.activityCheckpoint).toMatchObject({
        nextWindow: 1,
        result: { imported: 1 },
      });
      await prisma.garminPersonalConnection.update({
        where: { id: c.id },
        data: { leaseUntil: new Date(Date.now() - 1000) },
      });
      expect(await service.status(DELETED_USER_ID)).toMatchObject({
        status: 'queued',
      });
      expect((await connection()).version).toBe(job.version);
      await expect(service.run(job, attempt)).resolves.toMatchObject({
        imported: 2,
      });
    } finally {
      release([{ activityId: '333' }]);
    }
    await abandonedResult;
    expect(await personalActivities()).toBe(2);
    expect(client.download).toHaveBeenCalledTimes(2);
    expect(await connection()).toMatchObject({
      status: 'completed',
      activityCheckpoint: null,
    });
  });
});
