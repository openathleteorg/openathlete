import AdmZip from 'adm-zip';

import { MigrationSource } from '@openathlete/database';

import { detectSource } from './detect';

function zip(names: string[]): Buffer {
  const archive = new AdmZip();
  for (const name of names) archive.addFile(name, Buffer.from('x'));
  return archive.toBuffer();
}

const file = (path: string, bytes: Buffer = Buffer.from('x')) => ({
  path,
  bytes,
});

describe('detectSource', () => {
  it('recognises a Garmin archive by its DI_CONNECT folder', () => {
    const garmin = zip([
      'DI_CONNECT/DI-Connect-Wellness/sleep.json',
      'customer_data/customer.json',
    ]);
    expect(detectSource([file('b1fd_1.zip', garmin)])).toBe(
      MigrationSource.GARMIN,
    );
  });

  it('recognises Strava, zipped or sent loose', () => {
    const strava = zip(['activities.csv', 'activities/123.fit.gz']);
    expect(detectSource([file('export_9001.zip', strava)])).toBe(
      MigrationSource.STRAVA,
    );
    expect(detectSource([file('activities.csv'), file('profile.csv')])).toBe(
      MigrationSource.STRAVA,
    );
  });

  it('recognises TrainingPeaks by the names of its slices', () => {
    expect(
      detectSource([
        file('WorkoutExport--Ana Ruiz-2026-01-01-2026-10-24.zip'),
        file('MetricsExport-Ruiz-Ana-2025-12-06-2026-12-05.zip'),
      ]),
    ).toBe(MigrationSource.TRAININGPEAKS);
  });

  it('says nothing about workout files or a broken zip', () => {
    expect(detectSource([file('vo2.zwo'), file('run.fit')])).toBeNull();
    const broken = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from('nope'),
    ]);
    expect(detectSource([file('a.zip', broken)])).toBeNull();
  });
});
