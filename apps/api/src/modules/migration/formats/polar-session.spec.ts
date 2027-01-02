import { SPORT_TYPE } from '@openathlete/shared';

import { prepareManualTcx } from 'src/modules/core/helpers/manual-tcx-import';

import { readWorkoutFiles } from '../adapters/workout-files.adapter';
import { expandFiles } from '../archive';
import { recordedFile } from './activity-files';

// The FIT SDK is native ESM, which Jest's VM cannot load: take Node's copy
jest.mock('@garmin/fitsdk', () =>
  process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  ),
);

const session = (sport: string, name?: string) =>
  Buffer.from(
    JSON.stringify({
      name,
      startTime: '2026-09-25T07:57:53',
      timezoneOffsetMinutes: 120,
      durationMillis: 4000,
      hrAvg: 120,
      hrMax: 131,
      sport: { id: sport },
      exercises: [
        {
          samples: {
            samples: [
              {
                type: 'HEART_RATE',
                intervalMillis: 1000,
                values: [110, 0, 125, 131],
              },
            ],
          },
        },
      ],
    }),
  );

describe('Polar Flow export', () => {
  const zip = 'polar-user-data-export_1.zip';
  const read = () =>
    readWorkoutFiles(
      expandFiles([
        {
          path: `${zip}/training-session_2026-09-25_a.json`,
          bytes: session('1', 'Running'),
        },
        {
          path: `${zip}/training-session_2026-09-26_b.json`,
          bytes: session('83'),
        },
        { path: `${zip}/sleep_result_1.json`, bytes: Buffer.from('{}') },
        {
          path: `${zip}/training-session_broken.json`,
          bytes: Buffer.from('{'),
        },
      ]),
    );

  it('reads each session as an activity and skips the account data', () => {
    const bundle = read();
    expect(bundle.activities.map((a) => [a.format, a.sport, a.name])).toEqual([
      ['POLAR', SPORT_TYPE.RUNNING, 'Running'],
      ['POLAR', SPORT_TYPE.OTHER, null],
    ]);
    expect(bundle.unreadable).toEqual([
      { file: `${zip}/training-session_broken.json`, reason: 'parse_error' },
    ]);
  });

  it('becomes a TCX the recordings import reads, in UTC, without sensor gaps', () => {
    const file = recordedFile(session('1'), 'POLAR');
    expect(file).toMatchObject({ format: 'TCX', converted: true });
    const prepared = prepareManualTcx(file.bytes, SPORT_TYPE.RUNNING);
    expect(prepared.startDate.toISOString()).toBe('2026-09-25T05:57:53.000Z');
    expect(prepared.activity.movingTime).toBe(4);
    expect(prepared.activity.averageHeartrate).toBe(120);
    expect(prepared.activity.maxHeartrate).toBe(131);
    expect(file.bytes.toString()).not.toContain('<Value>0</Value>');
  });

  it('keeps altitudes at and below sea level', () => {
    const recorded = JSON.parse(session('1').toString());
    recorded.exercises[0].samples.samples.push({
      type: 'ALTITUDE',
      intervalMillis: 1000,
      values: [1, 0, -2, -3],
    });
    const file = recordedFile(Buffer.from(JSON.stringify(recorded)), 'POLAR');
    const xml = file.bytes.toString();
    for (const altitude of [1, 0, -2, -3])
      expect(xml).toContain(`<AltitudeMeters>${altitude}</AltitudeMeters>`);
    expect(
      prepareManualTcx(file.bytes, SPORT_TYPE.RUNNING).details?.stream,
    ).toHaveProperty('altitude');
  });
});
