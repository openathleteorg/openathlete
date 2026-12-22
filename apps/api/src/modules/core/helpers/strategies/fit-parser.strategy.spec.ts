import { FitParserStrategy } from './fit-parser.strategy';

jest.mock('@garmin/fitsdk', () => {
  const sdk = process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  );
  // Native ESM runs outside Jest's VM. Normalize Date objects into the test
  // realm so the parser's instanceof Date checks behave as in Node.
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

// Synthetic FIT bytes produced with the installed SDK; no athlete data.
const sdk = process.getBuiltinModule('module').createRequire(__filename)(
  '@garmin/fitsdk',
);

/** Three one-second records; `withoutPosition` lists records with no GPS fix. */
function fitFile(withoutPosition: number[], seconds = [0, 1, 2]) {
  const encoder = new sdk.Encoder();
  const start =
    (Date.parse('2020-01-02T09:00:00Z') - Date.UTC(1989, 11, 31)) / 1000;
  encoder.onMesg(0, {
    type: 'activity',
    manufacturer: 'development',
    product: 1,
    timeCreated: start,
  });
  for (const [i, second] of seconds.entries())
    encoder.onMesg(20, {
      timestamp: start + second,
      heartRate: 120 + i,
      ...(withoutPosition.includes(i)
        ? {}
        : { positionLat: 1000000 + i * 100, positionLong: 2000000 + i * 100 }),
    });
  encoder.onMesg(18, {
    startTime: start,
    timestamp: start + 2,
    totalElapsedTime: 2,
    totalTimerTime: 2,
    sport: 'running',
  });
  return Uint8Array.from(encoder.close()).buffer;
}

describe('FitParserStrategy GPS', () => {
  it('keeps positions aligned with time across a GPS gap', async () => {
    const { stream } = await new FitParserStrategy().parse(fitFile([1]));
    expect(stream.time).toHaveLength(3);
    expect(stream.latlng).toHaveLength(3);
    expect(stream.latlng![1]).toEqual([]);
    expect(stream.latlng![0]).toHaveLength(2);
    expect(stream.latlng![2]).toHaveLength(2);
    expect(stream.heartrate).toEqual([120, 121, 122]);
  });

  it('leaves out positions when the file has none', async () => {
    const { stream } = await new FitParserStrategy().parse(fitFile([0, 1, 2]));
    expect(stream.latlng).toBeUndefined();
    expect(stream.time).toHaveLength(3);
  });

  it('drops records written again with an earlier time', async () => {
    const { stream } = await new FitParserStrategy().parse(
      fitFile([], [0, 2, 1, 2, 3]),
    );
    expect(stream.time).toEqual([0, 2, 2, 3]);
    expect(stream.heartrate).toEqual([120, 121, 123, 124]);
    expect(stream.latlng).toHaveLength(4);
  });
});

/** The five fields, in the units the parser reports them in. */
type Dynamics = {
  verticalOscillation?: number;
  verticalRatio?: number;
  stepLength?: number;
  enhancedRespirationRate?: number;
  stanceTime?: number;
};

/** Values of a real run, so the numbers keep their order of size. */
const dynamics = (over: Dynamics = {}): Dynamics => ({
  verticalOscillation: 92.7,
  verticalRatio: 8.1,
  stepLength: 1126,
  enhancedRespirationRate: 34.9,
  stanceTime: 277,
  ...over,
});

/**
 * One record per entry, in the given seconds or 0, 1, 2 ...; an undefined
 * entry writes a record without the five fields, as a watch does while
 * walking.
 */
function dynamicsFitFile(
  records: (Dynamics | undefined)[],
  seconds?: number[],
) {
  const encoder = new sdk.Encoder();
  const start =
    (Date.parse('2020-01-02T09:00:00Z') - Date.UTC(1989, 11, 31)) / 1000;
  encoder.onMesg(0, {
    type: 'activity',
    manufacturer: 'development',
    product: 1,
    timeCreated: start,
  });
  records.forEach((record, i) =>
    encoder.onMesg(20, {
      timestamp: start + (seconds?.[i] ?? i),
      heartRate: 140 + i,
      ...(record ?? {}),
    }),
  );
  const last = seconds?.[records.length - 1] ?? records.length - 1;
  encoder.onMesg(18, {
    startTime: start,
    timestamp: start + last,
    totalElapsedTime: last,
    totalTimerTime: last,
    sport: 'running',
  });
  return Uint8Array.from(encoder.close()).buffer;
}

describe('FitParserStrategy running dynamics', () => {
  it('maps the five fields of each record into the stream', async () => {
    const { stream } = await new FitParserStrategy().parse(
      dynamicsFitFile([dynamics(), dynamics(), dynamics()]),
    );
    expect(stream.verticalOscillation).toEqual([92.7, 92.7, 92.7]);
    expect(stream.verticalRatio).toEqual([8.1, 8.1, 8.1]);
    expect(stream.stepLength).toEqual([1126, 1126, 1126]);
    expect(stream.respiration).toEqual([34.9, 34.9, 34.9]);
    expect(stream.stanceTime).toEqual([277, 277, 277]);
  });

  it('bridges a record without the fields', async () => {
    const { stream } = await new FitParserStrategy().parse(
      dynamicsFitFile([
        dynamics({ stanceTime: 270, verticalOscillation: 90 }),
        dynamics({ stanceTime: 270, verticalOscillation: 90 }),
        undefined,
        dynamics({ stanceTime: 290, verticalOscillation: 94 }),
        dynamics({ stanceTime: 290, verticalOscillation: 94 }),
      ]),
    );
    expect(stream.time).toHaveLength(5);
    // Interpolated between the records on either side of the gap
    expect(stream.stanceTime).toEqual([270, 270, 280, 290, 290]);
    expect(stream.verticalOscillation).toEqual([90, 90, 92, 94, 94]);
    expect(stream.verticalRatio).toHaveLength(5);
    expect(stream.stepLength).toHaveLength(5);
    expect(stream.respiration).toHaveLength(5);
  });

  it('reads a zero contact time as a missing sample', async () => {
    const { stream } = await new FitParserStrategy().parse(
      dynamicsFitFile([
        dynamics({ stanceTime: 270 }),
        dynamics({ stanceTime: 0 }),
        dynamics({ stanceTime: 290 }),
      ]),
    );
    // 0 ms is no contact time: the sample is bridged like an absent one
    expect(stream.stanceTime).toEqual([270, 280, 290]);
  });

  it('leaves a walking pause open on contact time', async () => {
    const { stream } = await new FitParserStrategy().parse(
      dynamicsFitFile(
        [dynamics(), dynamics(), undefined, dynamics()],
        [0, 1, 100, 101],
      ),
    );
    // A 99 s gap: the 60 s the other channels bridge is not enough here, and
    // an open gap stays a null rather than an invented value
    expect(stream.stanceTime).toEqual([277, 277, null, 277]);
    // The other channels bridge the same gap and keep their length
    expect(stream.stepLength).toEqual([1126, 1126, 1126, 1126]);
  });

  it('leaves out all five when the file carries none', async () => {
    const { stream } = await new FitParserStrategy().parse(
      dynamicsFitFile([undefined, undefined, undefined]),
    );
    expect(stream.verticalOscillation).toBeUndefined();
    expect(stream.verticalRatio).toBeUndefined();
    expect(stream.stepLength).toBeUndefined();
    expect(stream.respiration).toBeUndefined();
    expect(stream.stanceTime).toBeUndefined();
    expect(stream.heartrate).toEqual([140, 141, 142]);
  });
});

describe('FitParserStrategy laps', () => {
  it("keeps the watch's own lap distance and timer time", async () => {
    const encoder = new sdk.Encoder();
    const start =
      (Date.parse('2020-01-02T09:00:00Z') - Date.UTC(1989, 11, 31)) / 1000;
    encoder.onMesg(0, {
      type: 'activity',
      manufacturer: 'development',
      product: 1,
      timeCreated: start,
    });
    for (const second of [0, 6, 13, 20, 27, 34, 41])
      encoder.onMesg(20, { timestamp: start + second, distance: second * 4 });
    // A rep, then a recovery the runner paused for 5 s
    encoder.onMesg(19, {
      startTime: start,
      timestamp: start + 24,
      totalElapsedTime: 24.4,
      totalTimerTime: 24.4,
      totalDistance: 99.6,
    });
    encoder.onMesg(19, {
      startTime: start + 24,
      timestamp: start + 41,
      totalElapsedTime: 17,
      totalTimerTime: 12,
      totalDistance: 60,
    });
    encoder.onMesg(18, {
      startTime: start,
      timestamp: start + 41,
      totalElapsedTime: 41,
      totalTimerTime: 36,
      sport: 'running',
    });
    const { segments } = await new FitParserStrategy().parse(
      Uint8Array.from(encoder.close()).buffer,
    );
    expect(segments).toMatchObject([
      {
        startTimeSeconds: 0,
        endTimeSeconds: 24,
        totals: { distance: 99.6, movingTime: 24.4 },
      },
      {
        startTimeSeconds: 24,
        endTimeSeconds: 41,
        totals: { distance: 60, movingTime: 12 },
      },
    ]);
  });
});
