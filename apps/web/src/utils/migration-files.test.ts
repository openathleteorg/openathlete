import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import {
  folderFiles,
  looseFiles,
  needsZip,
  pickSize,
  zipPicks,
} from './migration-files';

function inFolder(path: string, content = 'x'): File {
  const file = new File([content], path.split('/').pop()!);
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
}

describe('migration files', () => {
  it('groups a folder into one row, and keeps loose files apart', () => {
    const picks = folderFiles([
      inFolder('strava/activities.csv', 'abc'),
      inFolder('strava/activities/1.fit.gz', 'de'),
    ]);
    expect(picks).toEqual([
      expect.objectContaining({ name: 'strava', size: 5, folder: true }),
    ]);
    expect(picks[0].files.map((item) => item.path)).toEqual([
      'strava/activities.csv',
      'strava/activities/1.fit.gz',
    ]);
    expect(pickSize(picks)).toBe(5);
  });

  it('zips folders and long lists, not a few loose files', () => {
    const few = looseFiles([new File(['a'], 'a.zwo')]);
    expect(needsZip(few)).toBe(false);
    const many = looseFiles(
      Array.from({ length: 21 }, (_, i) => new File(['a'], `${i}.fit`)),
    );
    expect(needsZip(many)).toBe(true);
    expect(needsZip(folderFiles([inFolder('x/a.fit')]))).toBe(true);
  });

  it('zips the selection with its paths, without what the OS adds', async () => {
    const zipped = await zipPicks(
      folderFiles([
        inFolder('strava/activities.csv', 'id,name'),
        inFolder('strava/.DS_Store'),
      ]),
    );
    expect(zipped.name).toBe('strava.zip');
    const entries = unzipSync(new Uint8Array(await zipped.arrayBuffer()));
    expect(Object.keys(entries)).toEqual(['strava/activities.csv']);
    expect(new TextDecoder().decode(entries['strava/activities.csv'])).toBe(
      'id,name',
    );
  });
});
