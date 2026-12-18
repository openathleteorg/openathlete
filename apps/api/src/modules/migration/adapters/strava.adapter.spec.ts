import AdmZip from 'adm-zip';
import { gzipSync } from 'node:zlib';

import { SPORT_TYPE } from '@openathlete/shared';

import { contentHash, expandFiles } from '../archive';
import { readStrava } from './strava.adapter';

// The FIT SDK is native ESM, which Jest's VM cannot load: take Node's copy
jest.mock('@garmin/fitsdk', () =>
  process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  ),
);

// Made up for the test, in the shape of Strava's archive: duplicate column
// names, a description with a comma and a line break, a hand-entered
// activity without a file
const CSV = [
  'Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Filename,Elapsed Time',
  '101,"Jan 5, 2026, 7:00:00 AM",Morning Run,Run,"Easy, legs\nfelt good",3600,10.2,activities/101.fit.gz,3600',
  '102,"Jan 6, 2026, 6:00:00 PM",Zwift,Virtual Ride,,3600,30,activities/102.gpx,3600',
  '103,"Jan 7, 2026, 8:00:00 AM",Yoga,Yoga,,1800,0,,1800',
].join('\n');

function archive(entries: Record<string, Buffer>) {
  const zip = new AdmZip();
  for (const [path, bytes] of Object.entries(entries)) zip.addFile(path, bytes);
  return [{ path: 'export_12345.zip', bytes: zip.toBuffer() }];
}

const FIT = Buffer.from('a fit file');
const GPX = Buffer.from('<gpx/>');

describe('readStrava', () => {
  it('lists the recorded files, named as on Strava', () => {
    const bundle = readStrava(
      expandFiles(
        archive({
          'activities.csv': Buffer.from(CSV),
          'activities/101.fit.gz': gzipSync(FIT),
          'activities/102.gpx': GPX,
          'profile.csv': Buffer.from('Athlete ID\n1'),
          'media/abc.jpg': Buffer.from('jpg'),
          'routes/1.gpx': GPX,
          'index.html': Buffer.from('<html/>'),
        }),
      ),
    );

    expect(bundle.activities).toEqual([
      {
        externalId: contentHash(FIT),
        path: 'export_12345.zip/activities/101.fit',
        format: 'FIT',
        name: 'Morning Run',
        description: 'Easy, legs\nfelt good',
        sport: SPORT_TYPE.RUNNING,
      },
      {
        externalId: contentHash(GPX),
        path: 'export_12345.zip/activities/102.gpx',
        format: 'GPX',
        name: 'Zwift',
        description: null,
        sport: SPORT_TYPE.VIRTUAL_RIDE,
      },
    ]);
    // Routes are plans, photos and profile are not training: left out
    expect(bundle.unreadable).toEqual([]);
    expect(bundle.warnings).toEqual([
      { code: 'activity_without_file', detail: '1', where: 'activities.csv' },
    ]);
  });

  it('finds the files column of an archive in another language', () => {
    const csv = [
      "ID de l'activité,Nom de l'activité,Nom du fichier",
      '101,Sortie,activities/101.tcx.gz',
    ].join('\n');
    const bundle = readStrava(
      expandFiles(
        archive({
          'activities.csv': Buffer.from(csv),
          'activities/101.tcx.gz': gzipSync(Buffer.from('<tcx/>')),
        }),
      ),
    );
    expect(bundle.activities).toEqual([
      expect.objectContaining({
        path: 'export_12345.zip/activities/101.tcx',
        format: 'TCX',
      }),
    ]);
    expect(bundle.warnings).toEqual([]);
  });

  it('takes recordings uploaded on their own, out of the archive', () => {
    const bundle = readStrava(
      expandFiles([
        { path: '20590741971.gpx', bytes: GPX },
        { path: '21750869607.fit.gz', bytes: gzipSync(FIT) },
      ]),
    );
    expect(bundle.activities.map((a) => [a.path, a.format])).toEqual([
      ['20590741971.gpx', 'GPX'],
      ['21750869607.fit', 'FIT'],
    ]);
    expect(bundle.unreadable).toEqual([]);
  });

  it('sends an archive it does not recognise to review', () => {
    const bundle = readStrava(
      expandFiles(archive({ 'data/everything.json': Buffer.from('{}') })),
    );
    expect(bundle.activities).toEqual([]);
    expect(bundle.unreadable).toEqual([
      {
        file: 'export_12345.zip/data/everything.json',
        reason: 'unsupported_type',
      },
    ]);
  });
});
