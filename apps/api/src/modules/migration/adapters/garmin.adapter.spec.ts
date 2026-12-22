import AdmZip from 'adm-zip';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MetricType } from '@openathlete/database';

import { expandFiles } from '../archive';
import { readGarmin } from './garmin.adapter';

// The FIT SDK is native ESM, which Jest's VM cannot load: take Node's copy
jest.mock('@garmin/fitsdk', () =>
  process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  ),
);
const { Encoder, Profile } = process
  .getBuiltinModule('module')
  .createRequire(__filename)('@garmin/fitsdk');

const RUN = readFileSync(
  join(__dirname, '../../../../../../e2e/fixtures/synthetic-run.fit'),
);

function monitoringFit(): Buffer {
  const encoder = new Encoder();
  encoder.onMesg(Profile.MesgNum.FILE_ID, {
    type: 'monitoringB',
    manufacturer: 'garmin',
    product: 0,
    serialNumber: 1,
  });
  return Buffer.from(encoder.close());
}

const json = (value: unknown) => Buffer.from(JSON.stringify(value));

/** In the shape of a real export, with made-up values */
function garminExport(): Buffer {
  const uploaded = new AdmZip();
  uploaded.addFile('someone_101.fit', RUN);
  uploaded.addFile('someone_102.fit', monitoringFit());
  uploaded.addFile('someone_103.gpx', Buffer.from('<gpx/>'));
  const outer = new AdmZip();
  const dir = 'DI_CONNECT';
  outer.addFile(
    `${dir}/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip`,
    uploaded.toBuffer(),
  );
  outer.addFile(
    `${dir}/DI-Connect-Aggregator/UDSFile_2026-08-23_2026-12-01.json`,
    json([
      {
        calendarDate: '2026-11-30',
        totalSteps: 12034,
        activeKilocalories: 600,
        bmrKilocalories: 1700,
        minHeartRate: 41,
        maxHeartRate: 171,
        restingHeartRate: 44,
      },
      // A day the watch stayed in a drawer
      { calendarDate: '2026-12-01', totalSteps: 0, restingHeartRate: 0 },
    ]),
  );
  outer.addFile(
    `${dir}/DI-Connect-Wellness/2026-11-01_2026-12-01_1_sleepData.json`,
    json([
      {
        calendarDate: '2026-11-30',
        sleepWindowConfirmationType: 'ENHANCED_CONFIRMED_FINAL',
        deepSleepSeconds: 5400,
        lightSleepSeconds: 14400,
        remSleepSeconds: 7200,
        awakeSleepSeconds: 900,
        sleepScores: { overallScore: 84 },
      },
    ]),
  );
  outer.addFile(
    `${dir}/DI-Connect-Wellness/2026-11-01_2026-12-01_1_healthStatusData.json`,
    json([
      {
        calendarDate: '2026-11-30',
        metrics: [
          { type: 'HRV', value: 58 },
          { type: 'HR', value: 47 },
        ],
      },
    ]),
  );
  outer.addFile(
    `${dir}/DI-Connect-Metrics/MetricsMaxMetData_20261001_20261201_1.json`,
    json([
      { calendarDate: '2026-11-29', vo2MaxValue: 56, sport: 'RUNNING' },
      { calendarDate: '2026-11-29', vo2MaxValue: 31, sport: 'WALKING' },
    ]),
  );
  outer.addFile(
    `${dir}/DI-Connect-Aggregator/HydrationLogFile_2026-08-23_2026-12-01.json`,
    json([]),
  );
  outer.addFile('customer_data/customer.json', json({}));
  outer.addFile('INREACH/mapdata-routes.gpx', Buffer.from('<gpx/>'));
  return outer.toBuffer();
}

describe('readGarmin', () => {
  const bundle = readGarmin(
    expandFiles([{ path: 'garmin.zip', bytes: garminExport() }]),
  );

  it('takes the recorded activities, not the devices’ monitoring files', () => {
    const uploaded =
      'garmin.zip/DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip';
    expect(bundle.activities.map((a) => [a.format, a.path])).toEqual([
      ['FIT', `${uploaded}/someone_101.fit`],
      ['GPX', `${uploaded}/someone_103.gpx`],
    ]);
  });

  it('reads the daily summaries, sleep, HRV and VO2max as metrics', () => {
    const value = (type: MetricType, date = '2026-11-30') =>
      bundle.metrics.find((m) => m.type === type && m.date === date)?.value;
    expect(value(MetricType.HR_REST)).toBe(44);
    expect(value(MetricType.DAILY_STEPS)).toBe(12034);
    expect(value(MetricType.DAILY_CALORIES)).toBe(2300);
    expect(value(MetricType.SLEEP_DURATION)).toBe(7.5);
    expect(value(MetricType.SLEEP_DEEP_DURATION)).toBe(1.5);
    expect(value(MetricType.SLEEP_SCORE)).toBe(84);
    expect(value(MetricType.HRV_LAST_NIGHT_AVG)).toBe(58);
    expect(value(MetricType.VO2MAX, '2026-11-29')).toBe(56);
    // No resting heart rate of 0 for a day without the watch
    expect(value(MetricType.HR_REST, '2026-12-01')).toBeUndefined();
  });

  it('leaves the rest of a Garmin export out, without a review', () => {
    expect(bundle.unreadable).toEqual([]);
  });

  it('knows a folder of the export sent alone', () => {
    const wellness = readGarmin([
      {
        path: 'DI-Connect-Wellness.zip/DI-Connect-Wellness/1_nutritionLogs.json',
        bytes: json([]),
      },
    ]);
    expect(wellness.unreadable).toEqual([]);
  });

  it('sends files from elsewhere to review', () => {
    const other = readGarmin([
      { path: 'notes.json', bytes: json({}) },
      { path: 'broken.fit', bytes: Buffer.from('not a fit') },
    ]);
    expect(other.unreadable).toEqual([
      { file: 'broken.fit', reason: 'unsupported_type' },
      { file: 'notes.json', reason: 'unsupported_type' },
    ]);
  });
});
