import type { ActivityStream } from '@openathlete/shared';

import {
  STREAM_FORMAT,
  packStream,
  streamDifference,
  unpackStream,
} from './stream-codec';

const roundTrip = async (stream: ActivityStream) => {
  const { data, format } = await packStream(stream);
  return unpackStream(data, format);
};

describe('stream codec', () => {
  it('gives back what sensors recorded', async () => {
    const stream: ActivityStream = {
      time: [0, 1, 2, 5],
      distance: [0, 3.21, 6.4, 15.05],
      altitude: [213, 212.8, -4.25, 0],
      latlng: [[45.187041, -5.706993], [], [-45.187, 179.999999], []],
      heartrate: [73, 73, 74, 190],
      speed: [null, 3.214, null, 0],
      timerPaused: [0, 1, 0, 0],
    };
    expect(await roundTrip(stream)).toEqual(stream);
  });

  it('keeps figures finer than any sensor', async () => {
    const back = await roundTrip({
      latlng: [[45.187041234567, 5.7069935]],
      gap: [3.123456789, 0.1 + 0.2],
      altitude: [212.80000305175],
    });
    expect(back.latlng![0][0]).toBeCloseTo(45.187041234567, 6);
    expect(back.gap).toEqual([3.123, 0.3]);
    expect(back.altitude).toEqual([212.8]);
  });

  it('does not let rounding add up along the activity', async () => {
    const distance = Array.from({ length: 100_000 }, (_, i) => i * 3.3333333);
    const back = await roundTrip({ distance });
    const worst = distance.reduce(
      (max, value, i) => Math.max(max, Math.abs(value - back.distance![i])),
      0,
    );
    expect(worst).toBeLessThan(0.00501);
  });

  it('packs the same recording into the same bytes, again and again', async () => {
    const first = await packStream({ time: [0, 1], gap: [3.12345, 2.5] });
    const again = await packStream(await unpackStream(first.data, 1));
    expect(again.sha256).toBe(first.sha256);
  });

  it('keeps exactly a channel it does not know or cannot scale', async () => {
    const stream = {
      dfaAlpha1: [0.7512345678901234, null],
      heartrate: [120, 'x'],
      watts: [Number.MAX_VALUE],
      latlng: [[45.123456789, 5, 210]],
    } as unknown as ActivityStream;
    expect(await roundTrip(stream)).toEqual(stream);
  });

  it('stores what JSON cannot say as a missing sample, as before', async () => {
    expect(await roundTrip({ gap: [NaN, Infinity, 2] })).toEqual({
      gap: [null, null, 2],
    });
  });

  it('names the channels and leaves the empty ones out', async () => {
    const packed = await packStream({ time: [0], watts: [], latlng: [[]] });
    expect(packed.channels).toEqual(['time', 'latlng']);
    expect((await packStream({})).channels).toEqual([]);
    expect(await roundTrip({})).toEqual({});
  });

  it('finds what packing would change beyond its precision', () => {
    const stream: ActivityStream = {
      distance: [0, 3.214],
      latlng: [[45.1870414, 5.7], []],
      heartrate: [120, 121],
    };
    const same = {
      ...stream,
      distance: [0, 3.21],
      latlng: [[45.187041, 5.7], []],
    };
    expect(streamDifference(stream, same as ActivityStream)).toBeNull();
    expect(streamDifference({ ...stream, watts: [] }, stream)).toBeNull();
    expect(streamDifference(stream, { ...stream, distance: [0, 3.2] })).toBe(
      'distance[1]',
    );
    expect(streamDifference(stream, { ...stream, latlng: [[], []] })).toBe(
      'latlng[0]',
    );
    expect(streamDifference(stream, { ...stream, heartrate: [120] })).toContain(
      'heartrate',
    );
    expect(streamDifference(stream, { distance: stream.distance })).toContain(
      'latlng',
    );
  });

  it('refuses a format it does not know and damaged bytes', async () => {
    const { data } = await packStream({ time: [0, 1] });
    await expect(unpackStream(data, STREAM_FORMAT + 1)).rejects.toThrow();
    await expect(
      unpackStream(data.subarray(0, 8), STREAM_FORMAT),
    ).rejects.toThrow();
  });
});
