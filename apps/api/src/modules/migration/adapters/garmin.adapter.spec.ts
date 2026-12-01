import AdmZip from 'adm-zip';

import { expandFiles } from '../archive';
import { readGarmin } from './garmin.adapter';

// The FIT SDK is native ESM, which Jest's VM cannot load: take Node's copy
jest.mock('@garmin/fitsdk', () =>
  process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  ),
);

describe('readGarmin', () => {
  it('takes the recordings out of the zips inside, and keeps the rest for review', () => {
    // As Garmin nests them: the uploaded files in zips of their own
    const uploaded = new AdmZip();
    uploaded.addFile('123_ACTIVITY.fit', Buffer.from('fit'));
    uploaded.addFile('456.gpx', Buffer.from('<gpx/>'));
    const outer = new AdmZip();
    outer.addFile(
      'DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip',
      uploaded.toBuffer(),
    );
    outer.addFile(
      'DI_CONNECT/DI-Connect-Wellness/1_sleepData.json',
      Buffer.from('[]'),
    );

    const bundle = readGarmin(
      expandFiles([{ path: 'garmin.zip', bytes: outer.toBuffer() }]),
    );

    expect(bundle.activities.map((a) => [a.format, a.path])).toEqual([
      [
        'FIT',
        'garmin.zip/DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip/123_ACTIVITY.fit',
      ],
      [
        'GPX',
        'garmin.zip/DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip/456.gpx',
      ],
    ]);
    expect(bundle.unreadable).toEqual([
      {
        file: 'garmin.zip/DI_CONNECT/DI-Connect-Wellness/1_sleepData.json',
        reason: 'unsupported_type',
      },
    ]);
  });
});
