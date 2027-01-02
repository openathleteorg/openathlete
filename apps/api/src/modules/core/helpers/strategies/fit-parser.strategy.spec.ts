import { uncompressActivityStream } from '../activity-stream';
import { extractGarminFitNutrition } from '../garmin';
import { prepareManualFit } from '../manual-fit-import';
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
function fitFile(
  withoutPosition: number[],
  seconds = [0, 1, 2],
  metadata?: {
    fileId: Record<string, unknown>;
    devices: Record<string, unknown>[];
    barometerData?: boolean;
  },
) {
  const encoder = new sdk.Encoder();
  const start =
    (Date.parse('2020-01-02T09:00:00Z') - Date.UTC(1989, 11, 31)) / 1000;
  encoder.onMesg(0, {
    type: 'activity',
    manufacturer: 'development',
    product: 1,
    timeCreated: start,
    ...metadata?.fileId,
  });
  for (const device of metadata?.devices ?? [])
    encoder.onMesg(23, { timestamp: start, ...device });
  if (metadata?.barometerData)
    encoder.onMesg(209, {
      timestamp: start,
      timestampMs: 0,
      sampleTimeOffset: [0],
      baroPres: [101325],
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

describe('FitParserStrategy limits', () => {
  it('stops decoding at the record that exceeds the limit', async () => {
    const read = jest.spyOn(
      (jest.requireMock('@garmin/fitsdk') as typeof sdk).Decoder.prototype,
      'read',
    );
    const file = fitFile([], [0, 1, 2, 3, 4]);

    await expect(new FitParserStrategy(2).parse(file)).rejects.toThrow(
      'FIT_LIMIT',
    );
    expect(read.mock.results[0].value.messages.recordMesgs).toHaveLength(3);
    await expect(new FitParserStrategy(5).parse(file)).resolves.toMatchObject({
      stream: { time: [0, 1, 2, 3, 4] },
    });
    read.mockRestore();
  });
});

/** The five fields, in the units the parser reports them in. */
type Dynamics = {
  verticalOscillation?: number;
  verticalRatio?: number;
  stepLength?: number;
  enhancedRespirationRate?: number;
  stanceTime?: number;
  leftRightBalance?: number;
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

  it.each([
    { gap: 15, dynamicsOpen: false, respirationOpen: false },
    { gap: 16, dynamicsOpen: true, respirationOpen: false },
    { gap: 60, dynamicsOpen: true, respirationOpen: false },
    { gap: 61, dynamicsOpen: true, respirationOpen: true },
  ])(
    'bridges running dynamics up to 15 s and respiration up to 60 s: $gap s',
    async ({ gap, dynamicsOpen, respirationOpen }) => {
      const { stream } = await new FitParserStrategy().parse(
        dynamicsFitFile([dynamics(), undefined, dynamics()], [0, 8, gap]),
      );
      const series = (value: number, open: boolean) => [
        value,
        open ? null : value,
        value,
      ];
      expect(stream.stanceTime).toEqual(series(277, dynamicsOpen));
      expect(stream.verticalOscillation).toEqual(series(92.7, dynamicsOpen));
      expect(stream.verticalRatio).toEqual(series(8.1, dynamicsOpen));
      expect(stream.stepLength).toEqual(series(1126, dynamicsOpen));
      expect(stream.respiration).toEqual(series(34.9, respirationOpen));
    },
  );

  it.each([
    { where: 'at the start', missing: 0, seconds: [0, 100, 101] },
    { where: 'mid-run', missing: 1, seconds: [0, 100, 200] },
    { where: 'at the end', missing: 2, seconds: [0, 1, 101] },
  ])(
    'keeps all five channels through the import with a long gap $where (#406)',
    async ({ missing, seconds }) => {
      const parsed = await new FitParserStrategy().parse(
        dynamicsFitFile(
          [0, 1, 2].map((i) => (i === missing ? undefined : dynamics())),
          seconds,
        ),
      );
      const { details, warnings } = prepareManualFit(parsed);
      const stream = uncompressActivityStream(details.stream);
      const open = (value: number) =>
        [0, 1, 2].map((i) => (i === missing ? null : value));
      expect(stream.stanceTime).toEqual(open(277));
      expect(stream.verticalOscillation).toEqual(open(92.7));
      expect(stream.verticalRatio).toEqual(open(8.1));
      expect(stream.stepLength).toEqual(open(1126));
      expect(stream.respiration).toEqual(open(34.9));
      expect(warnings).not.toContain('FIT_INCOMPLETE_CHANNELS');
    },
  );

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

describe('FitParserStrategy left/right balance', () => {
  const RIGHT = 0x80;
  const parse = async (balances: (number | undefined)[]) =>
    new FitParserStrategy().parse(
      dynamicsFitFile(
        balances.map((leftRightBalance) =>
          leftRightBalance === undefined ? undefined : { leftRightBalance },
        ),
      ),
    );

  it("stores the right leg's share", async () => {
    const { stream } = await parse([RIGHT + 50, RIGHT + 47, RIGHT + 100]);
    expect(stream.leftRightBalance).toEqual([50, 47, 100]);
  });

  it('reads the bare right flag as 0 % right', async () => {
    const { stream } = await parse([RIGHT, RIGHT + 50]);
    expect(stream.leftRightBalance).toEqual([0, 50]);
  });

  it('keeps even a one-second gap open', async () => {
    const parsed = await parse([RIGHT + 48, undefined, RIGHT + 52]);
    expect(parsed.stream.leftRightBalance).toEqual([48, null, 52]);
    // The import accepts the null and keeps the channel
    const { details } = prepareManualFit(parsed);
    expect(details.incomplete).toBe(false);
    expect(details.stream.leftRightBalance).toEqual([48, null, 52]);
  });

  it('leaves out a share of an unknown side or above 100 %', async () => {
    const { stream } = await parse([50, RIGHT + 101, RIGHT + 49]);
    expect(stream.leftRightBalance).toEqual([null, null, 49]);
    expect((await parse([50, 51])).stream.leftRightBalance).toBeUndefined();
  });

  it('leaves the channel out when the file carries none', async () => {
    const { stream } = await parse([undefined, undefined]);
    expect(stream.leftRightBalance).toBeUndefined();
  });
});

describe('FIT recording metadata', () => {
  it.each([
    ['antplus', 12, 'environment'],
    ['antplus', 15, 'speed_distance'],
    ['antplus', 16, 'control'],
    ['antplus', 17, 'fitness_equipment'],
    ['antplus', 18, 'blood_pressure'],
    ['antplus', 19, 'geocache'],
    ['antplus', 20, 'light_electric_vehicle'],
    ['antplus', 25, 'environment'],
    ['antplus', 26, 'racquet'],
    ['antplus', 27, 'control_hub'],
    ['antplus', 31, 'muscle_oxygen'],
    ['antplus', 34, 'shifting'],
    ['antplus', 35, 'bike_light_main'],
    ['antplus', 36, 'bike_light_shared'],
    ['antplus', 38, 'extended_display'],
    ['antplus', 40, 'bike_radar'],
    ['antplus', 46, 'bike_aero'],
    ['antplus', 119, 'weight_scale'],
    ['antplus', 124, 'stride_speed_distance'],
    ['bluetoothLowEnergy', 0, 'gps'],
    ['bluetoothLowEnergy', 6, 'footpod'],
    ['antplus', 1, 'unknown'],
    ['ant', 1, 'unknown'],
    ['ant', 34, 'unknown'],
    [undefined, 17, 'unknown'],
  ])(
    'maps the explicit FIT %s device type %s to %s',
    async (sourceType, deviceType, role) => {
      const { fit } = await new FitParserStrategy().parse(
        fitFile([], [0, 1, 2], {
          fileId: {},
          devices: [
            {
              deviceIndex: 1,
              sourceType,
              deviceType,
              productName: 'Test equipment',
            },
          ],
        }),
      );
      expect(fit?.recordingMetadata?.connectedEquipment).toEqual([
        { role, name: 'Test equipment' },
      ]);
    },
  );

  it('recognizes an explicit barometer data message without a device entry', async () => {
    const { fit } = await new FitParserStrategy().parse(
      fitFile([], [0, 1, 2], { fileId: {}, devices: [], barometerData: true }),
    );
    expect(fit?.recordingMetadata).toEqual({ version: 1, barometer: true });
  });
  it('retains explicit app, equipment roles and barometer evidence without identifiers', async () => {
    const { fit } = await new FitParserStrategy().parse(
      fitFile([], [0, 1, 2], {
        fileId: {
          manufacturer: 'virtualtraining',
          productName: 'Rouvy',
          serialNumber: 78787878,
        },
        devices: [
          {
            deviceIndex: 0,
            manufacturer: 'virtualtraining',
            productName: 'Rouvy',
            serialNumber: 78787878,
          },
          {
            deviceIndex: 1,
            sourceType: 'antplus',
            deviceType: 11,
            productName: 'Power meter 78787878',
            serialNumber: 78787878,
            antDeviceNumber: 65432,
          },
          {
            deviceIndex: 2,
            sourceType: 'bluetoothLowEnergy',
            deviceType: 7,
            productName: 'Indoor trainer',
          },
          { deviceIndex: 3, sourceType: 'local', deviceType: 4 },
          {
            deviceIndex: 1,
            sourceType: 'antplus',
            deviceType: 11,
            productName: 'Power meter 78787878',
          },
        ],
      }),
    );
    expect(fit?.recordingMetadata).toEqual({
      version: 1,
      appName: 'ROUVY',
      connectedEquipment: [
        { role: 'power', name: 'Power meter' },
        { role: 'trainer', name: 'Indoor trainer' },
      ],
      barometer: true,
    });
    expect(fit?.deviceName).toBeUndefined();
    expect(JSON.stringify(fit?.recordingMetadata)).not.toMatch(
      /78787878|65432/,
    );
  });

  it.each([
    ['Polar H10 8C2B5A29', 'Polar H10'],
    ['Wahoo KICKR 5A3B', 'Wahoo KICKR'],
    ['KICKR_12345', 'KICKR'],
    ['ASSIOMA12345L Duo', 'Duo'],
    ['SRM 1234', 'SRM'],
    ['Shimano FC-R9200P', 'Shimano FC-R9200P'],
    ['Garmin HRM-Pro Plus', 'Garmin HRM-Pro Plus'],
  ])(
    'keeps no identifier from the sensor name %s',
    async (productName, name) => {
      const { fit } = await new FitParserStrategy().parse(
        fitFile([], [0, 1, 2], {
          fileId: {},
          devices: [
            {
              deviceIndex: 1,
              sourceType: 'antplus',
              deviceType: 11,
              productName,
              antDeviceNumber: 1234,
            },
          ],
        }),
      );
      expect(fit?.recordingMetadata?.connectedEquipment).toEqual([
        { role: 'power', name },
      ]);
    },
  );

  it.each([
    [4315, 'Forerunner 965'],
    [4375, 'Fenix 7 Pro Solar'],
  ])('writes the Garmin model %s as people know it', async (product, name) => {
    const { fit } = await new FitParserStrategy().parse(
      fitFile([], [0, 1, 2], {
        fileId: { manufacturer: 'garmin', product },
        devices: [],
      }),
    );
    expect(fit?.deviceName).toBe(name);
  });

  it('deduplicates the Garmin short and full product IDs for the same sensor model', async () => {
    const { fit } = await new FitParserStrategy().parse(
      fitFile([], [0, 1, 2], {
        fileId: { manufacturer: 'garmin', product: 4062 },
        devices: [15, 3192].map((product) => ({
          deviceIndex: 5,
          manufacturer: 'garmin',
          product,
          deviceType: 123,
          sourceType: 'antplus',
        })),
      }),
    );
    expect(fit?.recordingMetadata?.connectedEquipment).toEqual([
      { role: 'speed', name: 'Garmin gen3Bsm' },
    ]);
  });

  it('identifies only the creator as the recording device and leaves missing evidence unknown', async () => {
    const parsed = await new FitParserStrategy().parse(
      fitFile([], [0, 1, 2], {
        fileId: { manufacturer: 'garmin', product: 4062 },
        devices: [
          {
            deviceIndex: 0,
            manufacturer: 'garmin',
            product: 4062,
            sourceType: 'local',
          },
          {
            deviceIndex: 1,
            sourceType: 'antplus',
            deviceType: 120,
            productName: 'Heart rate monitor',
          },
        ],
      }),
    );
    const { fit } = parsed;
    expect(fit?.deviceName).toBe('Edge 840');
    expect(fit?.recordingMetadata).toEqual({
      version: 1,
      connectedEquipment: [{ role: 'heart_rate', name: 'Heart rate monitor' }],
    });
    expect(prepareManualFit(parsed).activity).toMatchObject({
      deviceName: 'Edge 840',
      recordingMetadata: fit?.recordingMetadata,
    });
    const empty = await new FitParserStrategy().parse(fitFile([]));
    expect(empty.fit?.recordingMetadata).toBeUndefined();
    expect(empty.fit?.deviceName).toBeUndefined();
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

describe('FitParserStrategy Garmin nutrition', () => {
  const crc = (bytes: Uint8Array) =>
    bytes.reduce((sum, byte) => {
      sum ^= byte;
      for (let bit = 0; bit < 8; bit++)
        sum = sum & 1 ? (sum >> 1) ^ 0xa001 : sum >> 1;
      return sum;
    }, 0);

  it('reads the session fields the FIT profile does not name', async () => {
    const encoder = new sdk.Encoder();
    const start =
      (Date.parse('2020-01-02T09:00:00Z') - Date.UTC(1989, 11, 31)) / 1000;
    encoder.onMesg(0, {
      type: 'activity',
      manufacturer: 'garmin',
      product: 1,
      timeCreated: start,
    });
    for (const second of [0, 1, 2])
      encoder.onMesg(20, { timestamp: start + second, heartRate: 120 });
    encoder.onMesg(18, {
      startTime: start,
      timestamp: start + 2,
      totalElapsedTime: 2,
      totalTimerTime: 2,
      sport: 'running',
      totalCalories: 300,
      avgPower: 865,
      maxPower: 500,
    });
    const bytes = Uint8Array.from(encoder.close());
    // The SDK only encodes the fields it knows: renumber three of the same type
    for (const [known, unknown] of [
      [11, 177],
      [20, 178],
      [21, 179],
    ]) {
      const at = bytes.findIndex(
        (byte, i) =>
          byte === known && bytes[i + 1] === 2 && bytes[i + 2] === 0x84,
      );
      expect(at).toBeGreaterThan(0);
      bytes[at] = unknown;
    }
    const sum = crc(bytes.subarray(0, -2));
    bytes.set([sum & 0xff, sum >> 8], bytes.length - 2);

    const { fit } = await new FitParserStrategy().parse(bytes.buffer);
    expect(extractGarminFitNutrition(fit?.sessions, fit?.manufacturer)).toEqual(
      { caloriesConsumed: 300, sweatLostMl: 865, fluidsIngestedMl: 500 },
    );
  });
});

/** Heart rate and altitude at the given seconds, null where none is recorded */
function heartAndAltitudeFitFile(
  seconds: number[],
  heartrate: (number | null)[],
  altitude: (number | null)[],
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
  seconds.forEach((second, i) =>
    encoder.onMesg(20, {
      timestamp: start + second,
      distance: second * 3,
      ...(heartrate[i] === null ? {} : { heartRate: heartrate[i] }),
      ...(altitude[i] === null ? {} : { enhancedAltitude: altitude[i] }),
    }),
  );
  const last = seconds[seconds.length - 1];
  encoder.onMesg(18, {
    startTime: start,
    timestamp: start + last,
    totalElapsedTime: last,
    totalTimerTime: last,
    sport: 'running',
  });
  return Uint8Array.from(encoder.close()).buffer;
}

describe('FitParserStrategy heart rate and altitude gaps (#423)', () => {
  const parse = async (
    seconds: number[],
    heartrate: (number | null)[],
    altitude: (number | null)[],
  ) =>
    (
      await new FitParserStrategy().parse(
        heartAndAltitudeFitFile(seconds, heartrate, altitude),
      )
    ).stream;

  it.each([
    { where: 'at the start', missing: 0, seconds: [0, 100, 101] },
    { where: 'mid-run', missing: 1, seconds: [0, 100, 200] },
    { where: 'at the end', missing: 2, seconds: [0, 1, 101] },
  ])('keeps both aligned with time over a long gap $where', async (gap) => {
    const open = (values: number[]) =>
      values.map((value, i) => (i === gap.missing ? null : value));
    const stream = await parse(
      gap.seconds,
      open([140, 150, 160]),
      open([200, 210, 220]),
    );
    expect(stream.time).toEqual(gap.seconds);
    expect(stream.heartrate).toEqual(open([140, 150, 160]));
    expect(stream.altitude).toEqual(open([200, 210, 220]));
  });

  it('bridges a gap of 60 s, not one of 61 s', async () => {
    const heartrate = [140, null, 160];
    const altitude = [200, null, 220];
    const bridged = await parse([0, 30, 60], heartrate, altitude);
    expect(bridged.heartrate).toEqual([140, 150, 160]);
    expect(bridged.altitude).toEqual([200, 210, 220]);
    const open = await parse([0, 30, 61], heartrate, altitude);
    expect(open.heartrate).toEqual(heartrate);
    expect(open.altitude).toEqual(altitude);
  });

  it('leaves every sample of a long gap open, even next to a value', async () => {
    const seconds = Array.from({ length: 301 }, (_, i) => i);
    const heartrate = seconds.map((t) => (t > 100 && t < 200 ? null : 140));
    const altitude = seconds.map(() => 200);
    const stream = await parse(seconds, heartrate, altitude);
    expect(stream.heartrate).toEqual(heartrate);
    expect(stream.altitude).toEqual(altitude);
  });

  it('leaves out a sensor that never recorded', async () => {
    const none = [null, null, null];
    const stream = await parse([0, 1, 2], none, none);
    expect(stream.heartrate).toBeUndefined();
    expect(stream.altitude).toBeUndefined();
  });
});
