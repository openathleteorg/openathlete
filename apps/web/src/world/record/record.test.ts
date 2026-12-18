import { Decoder, Stream } from '@garmin/fitsdk';
import { describe, expect, it } from 'vitest';

import { ISLAND_ORIGIN, islandToLatLon } from '../island/geo';
import { encodeRideFit } from './fit';
import { type RideRecord, RideRecorder } from './recorder';
import { filledChannel, normalizedPower, summarize } from './summary';

const START = Date.UTC(2026, 10, 17, 17, 0, 0);

/** A recorder on a fake clock, ridden one frame of 0.25 s at a time */
function ride(
  seconds: number,
  sample: (t: number) => {
    powerW: number;
    heartRateBpm?: number | null;
    cadenceRpm?: number | null;
  },
  extra?: (recorder: RideRecorder, t: number) => void,
) {
  let now = START;
  const recorder = new RideRecorder(() => now);
  let distance = 0;
  for (let t = 0.25; t <= seconds; t += 0.25) {
    now += 250;
    distance += 8 * 0.25;
    extra?.(recorder, t);
    const s = sample(t);
    recorder.update(t, {
      powerW: s.powerW,
      cadenceRpm: s.cadenceRpm === undefined ? 90 : s.cadenceRpm,
      heartRateBpm: s.heartRateBpm === undefined ? 140 : s.heartRateBpm,
      speedMs: 8,
      distanceM: distance,
      altitudeM: 100 + t / 10,
      // Riding east from the island's origin
      position: islandToLatLon(distance, 0),
    });
  }
  return recorder.finish();
}

function decode(bytes: Uint8Array) {
  const decoder = new Decoder(Stream.fromByteArray(Array.from(bytes)));
  expect(decoder.isFIT()).toBe(true);
  expect(decoder.checkIntegrity()).toBe(true);
  const { messages, errors } = decoder.read();
  expect(errors).toEqual([]);
  return {
    fileIdMesgs: messages.fileIdMesgs ?? [],
    sessionMesgs: messages.sessionMesgs ?? [],
    activityMesgs: messages.activityMesgs ?? [],
    recordMesgs: (messages.recordMesgs ?? []) as unknown as Record<
      string,
      unknown
    >[],
    lapMesgs: messages.lapMesgs ?? [],
  };
}

describe('normalized power', () => {
  it('equals the power of a steady ride', () => {
    expect(normalizedPower(Array(120).fill(200))).toBe(200);
  });

  it('weighs hard efforts more than the mean does', () => {
    // 30 s on, 30 s off: mean 200 W
    const powers = Array.from({ length: 600 }, (_, i) =>
      Math.floor(i / 30) % 2 ? 0 : 400,
    );
    expect(normalizedPower(powers)).toBeGreaterThan(250);
  });

  it('is undefined under 30 s', () => {
    expect(normalizedPower([300, 300])).toBeNull();
  });
});

describe('recorder', () => {
  it('writes one sample per second ridden', () => {
    const record = ride(60, () => ({ powerW: 200 }));
    expect(record.samples).toHaveLength(60);
    expect(record.samples[1].at - record.samples[0].at).toBe(1000);
  });

  it('keeps pauses out of the timer time', () => {
    let pausedFrom = 0;
    const record = ride(
      60,
      () => ({ powerW: 200 }),
      (recorder, t) => {
        if (t === 30) {
          recorder.pause();
          pausedFrom = t;
        }
        if (pausedFrom && t === 30.25) recorder.resume();
      },
    );
    expect(record.pauses).toHaveLength(1);
    expect(summarize(record).timerS).toBe(60);
  });

  it('starts a lap on the next sample', () => {
    const record = ride(
      60,
      () => ({ powerW: 200 }),
      (recorder, t) => t === 20 && recorder.lap('Effort'),
    );
    expect(record.laps.map((l) => l.startIndex)).toEqual([0, 19]);
  });
});

describe('summary', () => {
  it('adds up a steady ride', () => {
    const summary = summarize(ride(600, () => ({ powerW: 250 })));
    expect(summary).toMatchObject({
      timerS: 600,
      avgPowerW: 250,
      maxPowerW: 250,
      normalizedPowerW: 250,
      workJ: 150000,
      avgHeartRateBpm: 140,
      avgCadenceRpm: 90,
    });
    expect(summary.distanceM).toBeCloseTo(4800);
    expect(summary.ascentM).toBe(60);
  });

  it('averages cadence over the seconds the legs turned', () => {
    const summary = summarize(
      ride(60, (t) => ({ powerW: 0, cadenceRpm: t <= 30 ? 90 : 0 })),
    );
    expect(summary.avgCadenceRpm).toBe(90);
  });

  it('fills a strap dropping out from the nearest value', () => {
    expect(filledChannel([null, 120, null, 125])).toEqual([120, 120, 120, 125]);
    expect(filledChannel([null, null])).toBeNull();
  });
});

describe('FIT file', () => {
  const record: RideRecord = ride(
    300,
    (t) => ({
      powerW: t < 150 ? 200 : 300,
      heartRateBpm: t > 100 && t < 110 ? null : 150,
    }),
    (recorder, t) => t === 150 && recorder.lap('Effort'),
  );

  it('is a valid activity the official decoder reads', async () => {
    const messages = decode(
      await encodeRideFit(record, { productName: 'OpenAthlete World' }),
    );
    expect(messages.fileIdMesgs[0].type).toBe('activity');
    expect(messages.sessionMesgs).toHaveLength(1);
    expect(messages.activityMesgs).toHaveLength(1);
  });

  it('files a virtual ride with its totals', async () => {
    const { sessionMesgs } = decode(
      await encodeRideFit(record, { productName: 'OpenAthlete World' }),
    );
    const session = sessionMesgs[0];
    expect(session.sport).toBe('cycling');
    expect(session.subSport).toBe('virtualActivity');
    expect(session.startTime).toEqual(new Date(START));
    expect(session.totalTimerTime).toBe(300);
    expect(session.totalTimerTime).toBeLessThanOrEqual(
      (session.totalElapsedTime ?? 0) + 1,
    );
    expect(session.avgPower).toBe(250);
    expect(session.totalDistance).toBeCloseTo(2400, 0);
    expect(session.numLaps).toBe(2);
  });

  it('gives every record the same channels, heart rate gaps filled', async () => {
    const { recordMesgs, lapMesgs } = decode(
      await encodeRideFit(record, { productName: 'OpenAthlete World' }),
    );
    expect(recordMesgs).toHaveLength(300);
    for (const field of ['power', 'heartRate', 'cadence', 'distance', 'speed'])
      expect(recordMesgs.every((r) => typeof r[field] === 'number')).toBe(true);
    expect(recordMesgs[104].heartRate).toBe(150);
    expect(lapMesgs.map((l) => l.avgPower)).toEqual([200, 300]);
  });

  it('draws the ride on the map, at its true distances', async () => {
    const { recordMesgs } = decode(
      await encodeRideFit(record, { productName: 'OpenAthlete World' }),
    );
    const degrees = (semicircles: unknown) =>
      ((semicircles as number) * 180) / 2 ** 31;
    const first = recordMesgs[0];
    const last = recordMesgs[recordMesgs.length - 1];
    expect(degrees(first.positionLat)).toBeCloseTo(ISLAND_ORIGIN.latitude, 3);
    // 8 m/s east for 300 s: 2.4 km of longitude at 39.6° N
    const metres =
      ((degrees(last.positionLong) - degrees(first.positionLong)) *
        Math.PI *
        6371008.8 *
        Math.cos((ISLAND_ORIGIN.latitude * Math.PI) / 180)) /
      180;
    expect(metres).toBeCloseTo(
      (last.distance as number) - (first.distance as number),
      -1,
    );
  });

  it('leaves out a channel no sensor gave', async () => {
    const noHr = ride(60, () => ({ powerW: 200, heartRateBpm: null }));
    const { recordMesgs, sessionMesgs } = decode(
      await encodeRideFit(noHr, { productName: 'OpenAthlete World' }),
    );
    expect(recordMesgs[0].heartRate).toBeUndefined();
    expect(sessionMesgs[0].avgHeartRate).toBeUndefined();
  });
});
