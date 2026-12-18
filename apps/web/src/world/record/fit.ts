import type {
  ActivityMesg,
  Encodable,
  EventMesg,
  FileIdMesg,
  LapMesg,
  RecordMesg,
  SessionMesg,
} from '@garmin/fitsdk';

import type { RideRecord } from './recorder';
import { filledChannel, summarize } from './summary';

/**
 * The ride as a FIT activity file, written with Garmin's own FIT SDK (the
 * one the API decodes with). Loaded on save only: the SDK's profile is large.
 */
export async function encodeRideFit(
  record: RideRecord,
  options: { productName: string },
): Promise<Uint8Array> {
  const { Encoder, Profile, Utils } = await import('@garmin/fitsdk');
  const fit = new Encoder();
  const encoder = {
    writeMesg<
      T extends
        | SessionMesg
        | LapMesg
        | RecordMesg
        | EventMesg
        | FileIdMesg
        | ActivityMesg,
    >(mesg: Encodable<T>) {
      fit.writeMesg(mesg);
    },
  };
  const total = summarize(record);
  const start = new Date(record.startedAt);
  const end = new Date(record.endedAt);
  const heartRate = filledChannel(record.samples.map((s) => s.heartRateBpm));
  const cadence = filledChannel(record.samples.map((s) => s.cadenceRpm));
  // Every record carries the same fields: the API drops a partial channel
  const cycling = {
    sport: 'cycling',
    // Virtual activity: the API files it as a virtual ride
    subSport: 'virtualActivity',
  } as const;
  const totals = (
    summary: ReturnType<typeof summarize>,
  ): Partial<SessionMesg & LapMesg> => ({
    totalElapsedTime: summary.elapsedS,
    totalTimerTime: summary.timerS,
    totalDistance: summary.distanceM,
    totalAscent: summary.ascentM,
    totalWork: summary.workJ,
    avgSpeed: summary.avgSpeedMs,
    maxSpeed: summary.maxSpeedMs,
    enhancedAvgSpeed: summary.avgSpeedMs,
    enhancedMaxSpeed: summary.maxSpeedMs,
    ...(summary.avgPowerW !== null && { avgPower: summary.avgPowerW }),
    ...(summary.maxPowerW !== null && { maxPower: summary.maxPowerW }),
    ...(summary.normalizedPowerW !== null && {
      normalizedPower: summary.normalizedPowerW,
    }),
    ...(summary.avgHeartRateBpm !== null && {
      avgHeartRate: summary.avgHeartRateBpm,
    }),
    ...(summary.maxHeartRateBpm !== null && {
      maxHeartRate: summary.maxHeartRateBpm,
    }),
    ...(summary.avgCadenceRpm !== null && {
      avgCadence: summary.avgCadenceRpm,
    }),
  });

  encoder.writeMesg<FileIdMesg>({
    mesgNum: Profile.MesgNum.FILE_ID,
    type: 'activity',
    manufacturer: 'development',
    product: 0,
    timeCreated: end,
    serialNumber: record.startedAt % 2 ** 32,
    productName: options.productName,
  });
  encoder.writeMesg<EventMesg>({
    mesgNum: Profile.MesgNum.EVENT,
    timestamp: start,
    event: 'timer',
    eventType: 'start',
  });

  const pauses = [...record.pauses];
  record.samples.forEach((sample, i) => {
    while (pauses.length && pauses[0].from <= sample.at) {
      const pause = pauses.shift()!;
      encoder.writeMesg<EventMesg>({
        mesgNum: Profile.MesgNum.EVENT,
        timestamp: new Date(pause.from),
        event: 'timer',
        eventType: 'stopAll',
      });
      encoder.writeMesg<EventMesg>({
        mesgNum: Profile.MesgNum.EVENT,
        timestamp: new Date(pause.to),
        event: 'timer',
        eventType: 'start',
      });
    }
    encoder.writeMesg<RecordMesg>({
      mesgNum: Profile.MesgNum.RECORD,
      timestamp: new Date(sample.at),
      power: sample.powerW,
      speed: sample.speedMs,
      enhancedSpeed: sample.speedMs,
      distance: sample.distanceM,
      altitude: sample.altitudeM,
      // The track, in the FIT's semicircles: the island on the sea
      ...(sample.position && {
        positionLat: Math.round((sample.position.latitude * 2 ** 31) / 180),
        positionLong: Math.round((sample.position.longitude * 2 ** 31) / 180),
      }),
      enhancedAltitude: sample.altitudeM,
      ...(heartRate && { heartRate: heartRate[i] }),
      ...(cadence && { cadence: cadence[i] }),
    });
  });

  encoder.writeMesg<EventMesg>({
    mesgNum: Profile.MesgNum.EVENT,
    timestamp: end,
    event: 'timer',
    eventType: 'stopAll',
  });

  record.laps.forEach((lap, i) => {
    const nextStart = record.laps[i + 1]?.startIndex ?? record.samples.length;
    const lapSummary = summarize(record, lap.startIndex, nextStart);
    const first = record.samples[lap.startIndex];
    const last = record.samples[nextStart - 1];
    encoder.writeMesg<LapMesg>({
      mesgNum: Profile.MesgNum.LAP,
      messageIndex: i,
      timestamp: new Date(last.at),
      // A sample stands for the second before it
      startTime: new Date(first.at - 1000),
      event: 'lap',
      eventType: 'stop',
      ...cycling,
      ...totals(lapSummary),
      totalElapsedTime: (last.at - first.at) / 1000 + 1,
    });
  });

  encoder.writeMesg<SessionMesg>({
    mesgNum: Profile.MesgNum.SESSION,
    messageIndex: 0,
    timestamp: end,
    startTime: start,
    event: 'session',
    eventType: 'stop',
    ...cycling,
    ...totals(total),
    firstLapIndex: 0,
    numLaps: record.laps.length,
  });
  encoder.writeMesg<ActivityMesg>({
    mesgNum: Profile.MesgNum.ACTIVITY,
    timestamp: end,
    totalTimerTime: total.timerS,
    numSessions: 1,
    type: 'manual',
    event: 'activity',
    eventType: 'stop',
    // FIT local time: seconds since the FIT epoch, on the rider's clock
    localTimestamp:
      Utils.convertDateToDateTime(end) - end.getTimezoneOffset() * 60,
  });
  return fit.close();
}
