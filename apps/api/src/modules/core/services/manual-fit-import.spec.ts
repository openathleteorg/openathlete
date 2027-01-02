import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { Prisma } from '@openathlete/database';

import { AuthUser } from '../../auth/decorators/user.decorator';
import { PrismaService } from '../../prisma/services/prisma.service';
import { QueueService } from '../../queue/queue.service';
import { uncompressActivityStream } from '../helpers/activity-stream';
import {
  MAX_MANUAL_FIT_BYTES,
  prepareManualFit,
  splitFitSessions,
} from '../helpers/manual-fit-import';
import { FitParserStrategy } from '../helpers/strategies/fit-parser.strategy';
import { unpackStream } from '../helpers/stream-codec';
import { ActivityDuplicateService } from './activity-duplicate.service';
import { ManualFitImportService } from './manual-fit-import.service';

jest.mock('@garmin/fitsdk', () => {
  const sdk = process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  );
  // Native ESM runs outside Jest's VM. Normalize Date objects into the test
  // realm so the production parser's instanceof Date checks behave as in Node.
  class Decoder extends sdk.Decoder {
    read(options: unknown) {
      const result = super.read(options);
      for (const messages of Object.values(result.messages ?? {})) {
        if (!Array.isArray(messages)) continue;
        for (const message of messages) {
          for (const [key, value] of Object.entries(message)) {
            if (Object.prototype.toString.call(value) === '[object Date]') {
              message[key] = new Date((value as Date).getTime());
            }
          }
        }
      }
      return result;
    }
  }
  return { ...sdk, Decoder };
});

// Synthetic FIT bytes are produced with the installed SDK; no athlete data.
const sdk = process.getBuiltinModule('module').createRequire(__filename)(
  '@garmin/fitsdk',
);
function fixture(
  options: {
    records?: boolean;
    sessions?: number;
    fileType?: string;
    partial?: boolean;
    gps?: boolean;
    missingGps?: number[];
    samples?: Record<string, unknown>[];
    /** Seconds from the start of each of the three records */
    seconds?: number[];
    timerEvents?: { seconds: number; type: string }[];
    session?: Record<string, unknown>;
  } = {},
) {
  const encoder = new sdk.Encoder();
  const start =
    (Date.parse('2020-01-02T09:00:00Z') - Date.UTC(1989, 11, 31)) / 1000;
  encoder.onMesg(0, {
    type: options.fileType ?? 'activity',
    manufacturer: 'development',
    product: 1,
    timeCreated: start,
  });
  if (options.records !== false) {
    for (let i = 0; i < 3; i++)
      encoder.onMesg(20, {
        timestamp: start + (options.seconds?.[i] ?? i),
        distance: i * 3,
        altitude: 100 + i,
        power: 200 + i,
        ...(!(options.partial && i === 1) ? { heartRate: 120 + i } : {}),
        ...(options.gps && !options.missingGps?.includes(i)
          ? { positionLat: 1000000 + i * 100, positionLong: 2000000 + i * 100 }
          : {}),
        ...options.samples?.[i],
      });
    encoder.onMesg(19, {
      startTime: start,
      timestamp: start + 2,
      totalElapsedTime: 2,
      totalTimerTime: 2,
    });
  }
  for (const { seconds, type } of options.timerEvents ?? []) {
    encoder.onMesg(21, {
      timestamp: start + seconds,
      event: 'timer',
      eventType: type,
    });
  }
  for (let i = 0; i < (options.sessions ?? 1); i++)
    encoder.onMesg(18, {
      startTime: start,
      timestamp: start + 2,
      totalElapsedTime: 2,
      totalTimerTime: 2,
      totalDistance: 6,
      totalAscent: 2,
      sport: 'running',
      subSport: 'trail',
      avgHeartRate: 121,
      maxHeartRate: 122,
      ...options.session,
    });
  return {
    originalname: 'synthetic.FIT',
    buffer: Buffer.from(encoder.close()),
    get size() {
      return this.buffer.length;
    },
  };
}
const parse = async (file = fixture()) =>
  prepareManualFit(
    await new FitParserStrategy().parse(Uint8Array.from(file.buffer).buffer),
  );
// The athlete always comes from the user ID, never from the token's profile.
const athlete = {
  userId: 4,
  email: 'athlete@example.test',
  athlete: { athleteId: 999 },
} as AuthUser;
function setup() {
  const db = {
    athlete: { findUnique: jest.fn().mockResolvedValue({ athleteId: 4 }) },
    eventActivity: {
      findUnique: jest.fn().mockResolvedValue(null),
      update: jest.fn(),
    },
    event: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(async ({ data }) => ({
        eventId: 90,
        ...data,
        activity: { eventActivityId: 80, eventId: 90 },
      })),
    },
    $transaction: jest.fn(),
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
  db.$transaction.mockImplementation(async (fn) => fn(db));
  const queue = {
    addActivityProcessingJob: jest.fn().mockResolvedValue(undefined),
  };
  const emitter = { emit: jest.fn() };
  const duplicates = { findDuplicate: jest.fn().mockResolvedValue(null) };
  return {
    db,
    queue,
    emitter,
    duplicates,
    service: new ManualFitImportService(
      db as unknown as PrismaService,
      queue as unknown as QueueService,
      duplicates as unknown as ActivityDuplicateService,
      emitter as unknown as EventEmitter2,
    ),
  };
}

describe('Manual FIT parsing', () => {
  test('accepts the synthetic run used by the end-to-end tests', async () => {
    const buffer = readFileSync(
      join(__dirname, '../../../../../../e2e/fixtures/synthetic-run.fit'),
    );
    const result = await parse({
      originalname: 'synthetic-run.fit',
      buffer,
      size: buffer.length,
    });
    expect(result.startDate).toEqual(new Date('2024-05-01T07:00:00Z'));
    expect(result.warnings).toEqual([]);
    expect(result.activity).toMatchObject({ sport: 'RUNNING', distance: 1666 });
  });
  test('decodes summary, GPS, streams and laps using the real SDK', async () => {
    const result = await parse(fixture({ gps: true }));
    expect(result.startDate).toEqual(new Date('2020-01-02T09:00:00Z'));
    expect(result.activity).toMatchObject({
      sport: 'TRAIL_RUNNING',
      distance: 6,
      movingTime: 2,
      elevationGain: 2,
      averageHeartrate: 121,
      maxHeartrate: 122,
    });
    const stream = uncompressActivityStream(result.details.stream);
    expect(stream.time).toEqual([0, 1, 2]);
    expect(stream.heartrate).toEqual([120, 121, 122]);
    expect(stream.latlng).toHaveLength(3);
    expect(result.details.segments).toHaveLength(1);
  });
  test.each([
    { missingGps: [0] },
    { missingGps: [1] },
    { missingGps: [2] },
    { missingGps: [0, 2] },
  ])(
    'keeps GPS gaps aligned at indices $missingGps',
    async ({ missingGps }) => {
      const result = await parse(fixture({ gps: true, missingGps }));
      const stream = uncompressActivityStream(result.details.stream);
      expect(stream.time).toEqual([0, 1, 2]);
      expect(stream.heartrate).toEqual([120, 121, 122]);
      expect(stream.latlng).toHaveLength(3);
      for (let i = 0; i < 3; i++) {
        expect(stream.latlng![i]).toEqual(
          missingGps.includes(i)
            ? []
            : [
                ((1000000 + i * 100) * 180) / 2 ** 31,
                ((2000000 + i * 100) * 180) / 2 ** 31,
              ],
        );
      }
    },
  );
  test('omits GPS when every record lacks coordinates', async () => {
    const result = await parse(fixture({ gps: true, missingGps: [0, 1, 2] }));
    expect(
      uncompressActivityStream(result.details.stream).latlng,
    ).toBeUndefined();
  });
  test('accepts indoor summary-only activities without inventing GPS', async () => {
    const result = await parse(
      fixture({
        records: false,
        session: { sport: 'training', subSport: 'strengthTraining' },
      }),
    );
    expect(result.activity.sport).toBe('WEIGHT_TRAINING');
    expect(result.details.stream).toEqual({});
    expect(result.warnings).toContain('FIT_NO_STREAM');
  });
  test('extracts watch-reported workoutRpe from FIT session messages', async () => {
    const withRpe = await parse(fixture({ session: { workoutRpe: 70 } }));
    expect(withRpe.activity.rpe).toBe(0.7);

    const withoutRpe = await parse(fixture());
    expect(withoutRpe.activity.rpe).toBeNull();
  });
  test('bridges a sensor missing from some records, as sparse recorders write them', async () => {
    // Gadgetbridge and smart bands leave heart rate out of some records:
    // the channel stays, so its graph and training load do too (#176)
    const result = await parse(fixture({ partial: true }));
    const stream = uncompressActivityStream(result.details.stream);
    expect(stream.heartrate).toEqual([120, 121, 122]);
    expect(stream.watts).toEqual([200, 201, 202]);
    expect(result.warnings).not.toContain('FIT_INCOMPLETE_CHANNELS');
  });
  test('keeps a channel whose first sample after a long pause is missing', async () => {
    // Garmin writes the record that resumes a pause without power or cadence
    const result = await parse(
      fixture({ partial: true, seconds: [0, 300, 301] }),
    );
    const stream = uncompressActivityStream(result.details.stream);
    expect(stream.heartrate).toEqual([120, null, 122]);
    expect(result.warnings).not.toContain('FIT_INCOMPLETE_CHANNELS');
  });
  test('keeps a channel with a real dropout, left open rather than shifted (#423)', async () => {
    const result = await parse(
      fixture({ partial: true, seconds: [0, 100, 200] }),
    );
    const stream = uncompressActivityStream(result.details.stream);
    expect(stream.heartrate).toEqual([120, null, 122]);
    expect(stream.watts).toEqual([200, 201, 202]);
    expect(result.warnings).not.toContain('FIT_INCOMPLETE_CHANNELS');
  });
  test.each([
    { where: 'at the start', missing: 0, seconds: [0, 100, 101] },
    { where: 'mid-ride', missing: 1, seconds: [0, 100, 200] },
    { where: 'at the end', missing: 2, seconds: [0, 1, 101] },
  ])(
    'keeps power and cadence with an open gap $where (#398)',
    async ({ missing, seconds }) => {
      const samples = [0, 1, 2].map((i) =>
        i === missing ? { power: undefined } : { cadence: 80 + i },
      );
      const result = await parse(fixture({ seconds, samples }));
      const stream = uncompressActivityStream(
        JSON.parse(JSON.stringify(result.details.stream)),
      );
      const open = (from: number) =>
        [0, 1, 2].map((i) => (i === missing ? null : from + i));
      expect(stream.watts).toEqual(open(200));
      expect(stream.cadence).toEqual(open(80));
      expect(result.warnings).not.toContain('FIT_INCOMPLETE_CHANNELS');
    },
  );
  test('bridges power and cadence over a gap of up to 15 s', async () => {
    const samples = [{ cadence: 80 }, { power: undefined }, { cadence: 90 }];
    const at = async (seconds: number[]) =>
      uncompressActivityStream(
        (await parse(fixture({ seconds, samples }))).details.stream,
      );
    const bridged = await at([0, 5, 15]);
    expect(bridged.watts?.[1]).toBeCloseTo(200 + 2 / 3, 6);
    expect(bridged.cadence?.[1]).toBeCloseTo(80 + 10 / 3, 6);
    const open = await at([0, 5, 16]);
    expect(open.watts).toEqual([200, null, 202]);
    expect(open.cadence).toEqual([80, null, 90]);
  });
  test('stores aligned FIT speed, distance and timer pauses through GPS dropouts', async () => {
    const { details, warnings } = await parse(
      fixture({
        gps: true,
        missingGps: [1],
        samples: [
          { distance: undefined },
          { enhancedSpeed: 2.5 },
          { speed: 0 },
        ],
        timerEvents: [
          { seconds: 0, type: 'start' },
          { seconds: 1, type: 'stopAll' },
          { seconds: 2, type: 'start' },
        ],
      }),
    );
    const stream = uncompressActivityStream(
      JSON.parse(JSON.stringify(details.stream)),
    );
    expect(stream.latlng?.[1]).toEqual([]);
    expect(stream.speed).toEqual([null, 2.5, 0]);
    expect(stream.distance).toEqual([3, 3, 6]);
    expect(stream.timerPaused).toEqual([0, 1, 0]);
    expect(warnings).not.toContain('FIT_INCOMPLETE_CHANNELS');
  });
  test('rejects corrupted files, planned workouts and multisession files', async () => {
    const broken = fixture();
    broken.buffer[broken.buffer.length - 1] ^= 255;
    await expect(parse(broken)).rejects.toThrow('FIT_INVALID');
    await expect(parse(fixture({ fileType: 'workout' }))).rejects.toThrow(
      'FIT_NOT_ACTIVITY',
    );
    await expect(parse(fixture({ sessions: 2 }))).rejects.toThrow(
      'FIT_MULTISPORT_UNSUPPORTED',
    );
    await expect(
      parse(fixture({ session: { sport: 'multisport' } })),
    ).rejects.toThrow('FIT_MULTISPORT_UNSUPPORTED');
  });
  test('rejects invalid duration and nonmonotonic timelines', async () => {
    await expect(
      parse(fixture({ session: { totalElapsedTime: 0, totalTimerTime: 0 } })),
    ).rejects.toThrow('FIT_INVALID');
    const parsed = await new FitParserStrategy().parse(
      Uint8Array.from(fixture().buffer).buffer,
    );
    parsed.stream.time = [2, 1, 0];
    expect(() => prepareManualFit(parsed)).toThrow('Invalid FIT timeline');
  });
  test('keeps a DFA α1 channel with null samples instead of rejecting it', async () => {
    const parsed = await new FitParserStrategy().parse(
      Uint8Array.from(fixture().buffer).buffer,
    );
    const n = parsed.stream.time?.length ?? 0;
    // Windows without enough beats yield null α1; prepareManualFit must tolerate
    // those nulls (and keep the numeric samples) rather than throwing FIT_INVALID.
    parsed.stream.dfaAlpha1 = Array.from({ length: n }, (_, i) =>
      i % 3 === 0 ? null : 0.72,
    );
    expect(() => prepareManualFit(parsed)).not.toThrow();
  });
});

describe('FIT files that are not plain recordings', () => {
  test('takes the timer of a hand-entered activity, or a timer a little long', async () => {
    const handEntered = await parse(
      fixture({
        records: false,
        session: { totalElapsedTime: 0, totalTimerTime: 1800 },
      }),
    );
    expect(handEntered.activity.movingTime).toBe(1800);
    expect(
      handEntered.endDate.getTime() - handEntered.startDate.getTime(),
    ).toBe(1800_000);
    const longTimer = await parse(
      fixture({ session: { totalElapsedTime: 2, totalTimerTime: 3 } }),
    );
    expect(longTimer.activity.movingTime).toBe(3);
  });

  test.each([
    { reportedElapsed: 12, expectedElapsed: 12 },
    { reportedElapsed: 8, expectedElapsed: 10 },
    { reportedElapsed: 0, expectedElapsed: 10 },
  ])(
    'uses the recorded span with an overstated timer and elapsed $reportedElapsed',
    async ({ reportedElapsed, expectedElapsed }) => {
      const result = await parse(
        fixture({
          seconds: [0, 5, 10],
          session: { totalElapsedTime: reportedElapsed, totalTimerTime: 30 },
        }),
      );
      expect(result.activity.movingTime).toBe(expectedElapsed);
      expect(+result.endDate - +result.startDate).toBe(expectedElapsed * 1000);
    },
  );

  test('keeps rounded moving time within fractional elapsed time', async () => {
    const result = await parse(
      fixture({
        seconds: [0, 5, 10],
        session: { totalElapsedTime: 10.8, totalTimerTime: 30 },
      }),
    );
    expect(result.activity.movingTime).toBe(10);
    expect(+result.endDate - +result.startDate).toBe(10_800);
  });

  test('excludes sampled intervals that overlap a recorded pause', async () => {
    const result = await parse(
      fixture({
        seconds: [0, 4, 10],
        timerEvents: [
          { seconds: 0, type: 'start' },
          { seconds: 5, type: 'stopAll' },
          { seconds: 8, type: 'start' },
          { seconds: 10, type: 'stopAll' },
        ],
        session: { totalElapsedTime: 10, totalTimerTime: 30 },
      }),
    );
    expect(result.activity.movingTime).toBe(4);
    expect(+result.endDate - +result.startDate).toBe(10_000);
  });

  test('rejects a large timer overrun without a usable timeline', async () => {
    const session = { totalElapsedTime: 10, totalTimerTime: 30 };
    await expect(parse(fixture({ records: false, session }))).rejects.toThrow(
      'FIT_INVALID',
    );
    await expect(
      parse(fixture({ seconds: [0, 0, 0], session })),
    ).rejects.toThrow('FIT_INVALID');
  });

  test('tells weighings and empty recordings from activities', async () => {
    // As scales export them: an "activity" file without a session
    await expect(parse(fixture({ sessions: 0 }))).rejects.toThrow(
      'FIT_NOT_ACTIVITY',
    );
    await expect(
      parse(
        fixture({
          records: false,
          session: { totalElapsedTime: 0, totalTimerTime: 0 },
        }),
      ),
    ).rejects.toThrow('FIT_NOT_ACTIVITY');
  });

  test.each([
    { swimElapsed: 4, swimTimer: 4, expectedSwim: 4 },
    { swimElapsed: 4, swimTimer: 30, expectedSwim: 4 },
    { swimElapsed: 0, swimTimer: 30, expectedSwim: 3 },
  ])(
    'splits a triathlon, with swim timer $swimTimer and elapsed $swimElapsed',
    ({ swimElapsed, swimTimer, expectedSwim }) => {
      const start = new Date('2026-06-01T07:00:00Z');
      const at = (seconds: number) =>
        new Date(start.getTime() + seconds * 1000);
      const session = (sport: number, from: number, seconds: number) => ({
        sport,
        startTime: at(from),
        totalElapsedTime: seconds,
        totalTimerTime: seconds,
      });
      const swimSession = {
        ...session(5, 0, swimElapsed),
        totalTimerTime: swimTimer,
      };
      const parts = splitFitSessions({
        // Swim 0-3, transition 4, bike 5-7, transition 8, run 9-10.
        stream: {
          time: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
          distance: [0, 10, 20, 30, 35, 100, 200, 300, 305, 310, 320],
          heartrate: [100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110],
          // On the bike only
          watts: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((t) =>
            t >= 5 && t <= 7 ? 200 : null,
          ),
        },
        segments: [
          { startTimeSeconds: 0, endTimeSeconds: 4, orderIndex: 0 },
          { startTimeSeconds: 5, endTimeSeconds: 8, orderIndex: 1 },
        ],
        fit: {
          fileType: 4,
          decodeErrors: false,
          sessions: [
            swimSession,
            session(3, 4, 1),
            session(2, 5, 3),
            session(3, 8, 1),
            session(1, 9, 2),
          ],
        },
      });

      expect(parts).toHaveLength(3);
      const [swim, bike] = parts;
      expect(swim.fit?.sessions).toEqual([swimSession]);
      expect(swim.stream.time).toEqual([0, 1, 2, 3]);
      expect(bike.stream).toEqual({
        time: [0, 1, 2],
        distance: [0, 100, 200],
        heartrate: [105, 106, 107],
        watts: [200, 200, 200],
      });
      expect(swim.stream).not.toHaveProperty('watts');
      expect(bike.segments).toEqual([
        { startTimeSeconds: 0, endTimeSeconds: 3, orderIndex: 0 },
      ]);
      const [preparedSwim, preparedBike, preparedRun] =
        parts.map(prepareManualFit);
      expect(preparedSwim.activity.movingTime).toBe(expectedSwim);
      expect(+preparedSwim.endDate - +preparedSwim.startDate).toBe(
        expectedSwim * 1000,
      );
      expect(preparedBike.activity).toMatchObject({
        sport: 'CYCLING',
        movingTime: 3,
      });
      expect(preparedBike.startDate).toEqual(at(5));
      expect(preparedBike.endDate).toEqual(at(8));
      expect(preparedRun.activity).toMatchObject({
        sport: 'RUNNING',
        movingTime: 2,
      });
      expect(preparedRun.startDate).toEqual(at(9));
      expect(preparedRun.endDate).toEqual(at(11));
    },
  );
});

describe('Manual FIT ownership and persistence', () => {
  afterEach(() => jest.restoreAllMocks());
  test('binds import to authenticated user, writes atomically and queues an old activity as history', async () => {
    const { db, queue, service, emitter } = setup();
    const result = await service.import(athlete, fixture(), 'Test trail');
    expect(emitter.emit).not.toHaveBeenCalled();
    expect(db.athlete.findUnique).toHaveBeenCalledWith({
      where: { userId: 4 },
    });
    const data = db.event.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      athleteId: 4,
      type: 'ACTIVITY',
      name: 'Test trail',
    });
    expect(data.activity.create.externalId).toMatch(
      /^fit-manual:4:[a-f0-9]{64}$/,
    );
    expect(data.activity.create.provider).toBeNull();
    expect(data.activity.create.segments.create).toHaveLength(1);
    expect(queue.addActivityProcessingJob).toHaveBeenCalledWith(80, 90, true);
    expect(result).toMatchObject({
      eventId: 90,
      alreadyImported: false,
      processingQueued: true,
    });
  });
  test('processes an activity of the last days as new and announces it', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2020-01-08T09:00:00Z'));
    const { queue, service, emitter } = setup();
    await service.import(athlete, fixture(), 'Test trail');
    expect(emitter.emit).toHaveBeenCalledWith(
      'coach.activity.notice',
      expect.objectContaining({
        payload: { eventId: 90, kind: 'ACTIVITY', deliveryKey: 'import:90' },
      }),
    );
    expect(queue.addActivityProcessingJob).toHaveBeenCalledWith(80, 90, false);
  });
  test('the same recent file again stays quiet', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2020-01-03T09:00:00Z'));
    const { db, queue, service, emitter } = setup();
    db.eventActivity.findUnique.mockResolvedValue({
      eventId: 90,
      eventActivityId: 80,
      event: { name: 'Original', startDate: new Date('2020-01-02T09:00:00Z') },
    });
    await service.import(athlete, fixture(), 'Test trail');
    expect(emitter.emit).not.toHaveBeenCalled();
    expect(queue.addActivityProcessingJob).toHaveBeenCalledWith(80, 90, true);
  });
  test('denies accounts without an athlete profile', async () => {
    const { db, service } = setup();
    db.athlete.findUnique.mockResolvedValue(null);
    await expect(
      service.import(athlete, fixture(), 'Test'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.event.create).not.toHaveBeenCalled();
  });
  test('rejects missing, invalid and oversized files before writing', async () => {
    const { db, service } = setup();
    await expect(
      service.import(athlete, undefined, 'Test'),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.import(
        athlete,
        { ...fixture(), originalname: 'bad.zip' },
        'Test',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.import(
        athlete,
        { ...fixture(), size: MAX_MANUAL_FIT_BYTES + 1 },
        'Test',
      ),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
    await expect(
      service.import(
        athlete,
        { originalname: 'bad.fit', buffer: Buffer.from('invalid'), size: 7 },
        'Test',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(db.event.create).not.toHaveBeenCalled();
  });
  test('does not overwrite a synced activity with the same start time', async () => {
    const { db, service } = setup();
    db.event.findFirst.mockResolvedValue({ eventId: 42 });
    await expect(
      service.import(athlete, fixture(), 'Test'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(db.event.create).not.toHaveBeenCalled();
  });
  test('refuses a file of a workout a provider already synced', async () => {
    const { db, duplicates, service } = setup();
    duplicates.findDuplicate.mockResolvedValue({
      eventId: 42,
      eventActivityId: 43,
    });
    await expect(service.import(athlete, fixture(), 'Test')).rejects.toThrow(
      'FIT_DUPLICATE_TIME',
    );
    expect(duplicates.findDuplicate).toHaveBeenCalledWith(
      4,
      expect.objectContaining({
        source: 'FILE',
        startDate: new Date('2020-01-02T09:00:00Z'),
      }),
      db,
    );
    expect(db.event.create).not.toHaveBeenCalled();
  });
  test('same-file retry reuses existing activity and can retry queue submission', async () => {
    const { db, queue, service } = setup();
    db.eventActivity.findUnique.mockResolvedValue({
      eventId: 90,
      eventActivityId: 80,
      event: { name: 'Original', startDate: new Date('2020-01-02T09:00:00Z') },
    });
    const result = await service.import(athlete, fixture(), 'Renamed file');
    expect(result.alreadyImported).toBe(true);
    expect(result.name).toBe('Original');
    expect(db.event.create).not.toHaveBeenCalled();
    expect(queue.addActivityProcessingJob).toHaveBeenCalledWith(80, 90, true);
  });
  test('same-file retry restores missing GPS without overwriting any other data', async () => {
    const { db, service } = setup();
    db.eventActivity.findUnique.mockResolvedValue({
      eventId: 90,
      eventActivityId: 80,
      event: { name: 'Original', startDate: new Date('2020-01-02T09:00:00Z') },
      stream: { time: [0, 1, 2], heartrate: [99, 100, 101] },
    });
    const result = await service.import(
      athlete,
      fixture({ gps: true, missingGps: [1] }),
      'New name',
    );
    expect(result.name).toBe('Original');
    expect(db.event.create).not.toHaveBeenCalled();
    const update = db.eventActivity.update.mock.calls[0][0];
    expect(Object.keys(update.data)).toEqual(['stream', 'storedStream']);
    const { data, format } = update.data.storedStream.upsert.update;
    const stream = await unpackStream(data, format);
    expect(stream.heartrate).toEqual([99, 100, 101]);
    expect(stream.latlng?.map((p) => p.length)).toEqual([2, 0, 2]);
  });
  test.each([
    { time: [0, 2, 3] },
    {
      time: [0, 1, 2],
      latlng: [
        [40, 1],
        [40, 1],
        [40, 1],
      ],
    },
  ])(
    'does not replace existing GPS or repair a different timeline',
    async (stream) => {
      const { db, service } = setup();
      db.eventActivity.findUnique.mockResolvedValue({
        eventId: 90,
        eventActivityId: 80,
        stream,
        event: {
          name: 'Original',
          startDate: new Date('2020-01-02T09:00:00Z'),
        },
      });
      await service.import(athlete, fixture({ gps: true }), 'Test');
      expect(db.eventActivity.update).not.toHaveBeenCalled();
    },
  );
  test('takes the athlete lock before checking for copies', async () => {
    const { db, service } = setup();
    await service.import(athlete, fixture(), 'Test');
    expect(db.$executeRaw).toHaveBeenCalledTimes(1);
    expect(db.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      db.eventActivity.findUnique.mock.invocationCallOrder[0],
    );
  });
  test('answers with the copy saved meanwhile by another request', async () => {
    const { db, service } = setup();
    db.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique constraint', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    db.eventActivity.findUnique.mockResolvedValue({
      eventId: 91,
      eventActivityId: 81,
      event: { name: 'Earlier', startDate: new Date() },
    });
    expect(await service.import(athlete, fixture(), 'Test')).toMatchObject({
      eventId: 91,
      alreadyImported: true,
    });
  });
  test('reports a conflict when a unique key fails with no copy', async () => {
    const { db, service } = setup();
    db.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('unique constraint', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    await expect(service.import(athlete, fixture(), 'Test')).rejects.toThrow(
      'FIT_CONFLICT',
    );
  });
  test('queue failure reports a saved activity, not a failed import', async () => {
    const { queue, service } = setup();
    queue.addActivityProcessingJob.mockRejectedValue(
      new Error('Redis unavailable'),
    );
    expect(await service.import(athlete, fixture(), 'Test')).toMatchObject({
      eventId: 90,
      alreadyImported: false,
      processingQueued: false,
    });
  });
});

describe('Manual GPX import', () => {
  // Three synthetic points, one minute apart, ~111 m apart.
  const gpxFile = (type = 'running', name = 'run.gpx') => {
    const points = [0, 1, 2]
      .map(
        (i) =>
          `<trkpt lat="${43 + i * 0.001}" lon="-8"><ele>${10 + i * 5}</ele><time>2020-01-02T09:0${i}:00Z</time></trkpt>`,
      )
      .join('');
    const buffer = Buffer.from(
      `<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1"><trk><type>${type}</type><trkseg>${points}</trkseg></trk></gpx>`,
    );
    return { originalname: name, buffer, size: buffer.length };
  };

  test('stores a GPX like a FIT file, with its own source and sport', async () => {
    const { db, queue, service } = setup();
    const result = await service.importGpx(athlete, gpxFile(), 'Rodaje');
    expect(db.athlete.findUnique).toHaveBeenCalledWith({
      where: { userId: 4 },
    });
    const data = db.event.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      athleteId: 4,
      type: 'ACTIVITY',
      name: 'Rodaje',
      startDate: new Date('2020-01-02T09:00:00Z'),
      endDate: new Date('2020-01-02T09:02:00Z'),
    });
    expect(data.activity.create).toMatchObject({
      sport: 'RUNNING',
      provider: null,
      movingTime: 120,
      elevationGain: 10,
    });
    expect(data.activity.create.distance).toBeGreaterThan(200);
    expect(data.activity.create.externalId).toMatch(
      /^gpx-manual:4:[a-f0-9]{64}$/,
    );
    expect(data.activity.create.segments.create).toEqual([]);
    expect(queue.addActivityProcessingJob).toHaveBeenCalledWith(80, 90, true);
    expect(result).toMatchObject({ eventId: 90, warnings: [] });
  });

  test('uses the sport the athlete chose', async () => {
    const { db, service } = setup();
    await service.importGpx(athlete, gpxFile(), 'Rodaje', 'HIKING' as never);
    expect(db.event.create.mock.calls[0][0].data.activity.create.sport).toBe(
      'HIKING',
    );
  });

  test('applies the same ownership, file and duplicate rules', async () => {
    const { db, service } = setup();
    await expect(
      service.importGpx(athlete, gpxFile('running', 'run.fit'), 'Rodaje'),
    ).rejects.toThrow('GPX_INVALID');
    await expect(
      service.importGpx(
        athlete,
        { ...gpxFile(), size: MAX_MANUAL_FIT_BYTES + 1 },
        'Rodaje',
      ),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
    db.event.findFirst.mockResolvedValue({ eventId: 42 });
    await expect(
      service.importGpx(athlete, gpxFile(), 'Rodaje'),
    ).rejects.toThrow('GPX_DUPLICATE_TIME');
    db.athlete.findUnique.mockResolvedValue(null);
    await expect(
      service.importGpx(athlete, gpxFile(), 'Rodaje'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.event.create).not.toHaveBeenCalled();
  });

  test('a FIT file sent as GPX is refused as invalid', async () => {
    const { service } = setup();
    await expect(
      service.importGpx(
        athlete,
        { ...fixture(), originalname: 'synthetic.gpx' },
        'Rodaje',
      ),
    ).rejects.toThrow('GPX_INVALID');
  });

  test('the same GPX again returns the stored activity', async () => {
    const { db, service } = setup();
    const file = gpxFile();
    await service.importGpx(athlete, file, 'Rodaje');
    const externalId = db.event.create.mock.calls[0][0].data.activity.create
      .externalId as string;
    db.eventActivity.findUnique.mockResolvedValue({
      eventActivityId: 80,
      eventId: 90,
      externalId,
      stream: db.event.create.mock.calls[0][0].data.activity.create.stream,
      event: { startDate: new Date('2020-01-02T09:00:00Z'), name: 'Rodaje' },
    });
    const again = await service.importGpx(athlete, file, 'Other name');
    expect(db.eventActivity.findUnique).toHaveBeenLastCalledWith({
      where: { externalId },
      include: { event: true, storedStream: true },
    });
    expect(db.event.create).toHaveBeenCalledTimes(1);
    expect(db.eventActivity.update).not.toHaveBeenCalled();
    expect(again).toMatchObject({ alreadyImported: true, name: 'Rodaje' });
  });
});

describe('Manual TCX import', () => {
  // Three synthetic points, one minute apart, ~111 m apart, in one lap.
  const tcxFile = (sport = 'Running', name = 'run.tcx') => {
    const points = [0, 1, 2]
      .map(
        (i) =>
          `<Trackpoint><Time>2020-01-02T09:0${i}:00Z</Time><Position><LatitudeDegrees>${43 + i * 0.001}</LatitudeDegrees><LongitudeDegrees>-8</LongitudeDegrees></Position><AltitudeMeters>${10 + i * 5}</AltitudeMeters></Trackpoint>`,
      )
      .join('');
    const buffer = Buffer.from(
      `<?xml version="1.0"?><TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="${sport}"><Id>2020-01-02T09:00:00Z</Id><Lap StartTime="2020-01-02T09:00:00Z"><TotalTimeSeconds>120</TotalTimeSeconds><DistanceMeters>230</DistanceMeters><Track>${points}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`,
    );
    return { originalname: name, buffer, size: buffer.length };
  };

  test('stores a TCX like a FIT file, with its own source, sport and laps', async () => {
    const { db, queue, service } = setup();
    const result = await service.importTcx(athlete, tcxFile(), 'Rodaje');
    const data = db.event.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      athleteId: 4,
      type: 'ACTIVITY',
      name: 'Rodaje',
      startDate: new Date('2020-01-02T09:00:00Z'),
      endDate: new Date('2020-01-02T09:02:00Z'),
    });
    expect(data.activity.create).toMatchObject({
      sport: 'RUNNING',
      provider: null,
      // The lap's own distance and timer time
      distance: 230,
      movingTime: 120,
      elevationGain: 10,
    });
    expect(data.activity.create.externalId).toMatch(
      /^tcx-manual:4:[a-f0-9]{64}$/,
    );
    expect(data.activity.create.segments.create).toHaveLength(1);
    expect(queue.addActivityProcessingJob).toHaveBeenCalledWith(80, 90, true);
    expect(result).toMatchObject({ eventId: 90, warnings: [] });
  });

  test('uses the sport the athlete chose', async () => {
    const { db, service } = setup();
    await service.importTcx(
      athlete,
      tcxFile('Other'),
      'Rodaje',
      'HIKING' as never,
    );
    expect(db.event.create.mock.calls[0][0].data.activity.create.sport).toBe(
      'HIKING',
    );
  });

  test('applies the same ownership, file and duplicate rules', async () => {
    const { db, service } = setup();
    await expect(
      service.importTcx(athlete, tcxFile('Running', 'run.gpx'), 'Rodaje'),
    ).rejects.toThrow('TCX_INVALID');
    await expect(
      service.importTcx(
        athlete,
        { ...tcxFile(), size: MAX_MANUAL_FIT_BYTES + 1 },
        'Rodaje',
      ),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
    db.event.findFirst.mockResolvedValue({ eventId: 42 });
    await expect(
      service.importTcx(athlete, tcxFile(), 'Rodaje'),
    ).rejects.toThrow('TCX_DUPLICATE_TIME');
    db.athlete.findUnique.mockResolvedValue(null);
    await expect(
      service.importTcx(athlete, tcxFile(), 'Rodaje'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.event.create).not.toHaveBeenCalled();
  });

  test('a GPX sent as TCX is refused as invalid', async () => {
    const { service } = setup();
    const gpx = Buffer.from('<?xml version="1.0"?><gpx version="1.1"/>');
    await expect(
      service.importTcx(
        athlete,
        { originalname: 'run.tcx', buffer: gpx, size: gpx.length },
        'Rodaje',
      ),
    ).rejects.toThrow('TCX_INVALID');
  });
});
