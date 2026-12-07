import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FIT_FILE_TYPE, fitFileType } from './fit-file-type';

const { Encoder, Profile } = process
  .getBuiltinModule('module')
  .createRequire(__filename)('@garmin/fitsdk');

function fit(type: string): Uint8Array {
  const encoder = new Encoder();
  encoder.onMesg(Profile.MesgNum.FILE_ID, {
    type,
    manufacturer: 'development',
    product: 0,
    serialNumber: 1,
  });
  return encoder.close();
}

describe('fitFileType', () => {
  it('reads the type of the file_id message', () => {
    expect(fitFileType(fit('workout'))).toBe(FIT_FILE_TYPE.WORKOUT);
    expect(fitFileType(fit('monitoringB'))).toBe(32);
  });

  it('reads a recorded activity', () => {
    const bytes = readFileSync(
      join(__dirname, '../../../../../../e2e/fixtures/synthetic-run.fit'),
    );
    expect(fitFileType(bytes)).toBe(FIT_FILE_TYPE.ACTIVITY);
  });

  it('gives null for anything else', () => {
    expect(fitFileType(Buffer.from('<gpx/>'))).toBeNull();
    expect(fitFileType(Buffer.from('a fit file, not really'))).toBeNull();
  });
});
