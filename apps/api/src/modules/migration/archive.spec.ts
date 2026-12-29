import AdmZip from 'adm-zip';
import { strToU8, zipSync } from 'fflate';
import { gzipSync } from 'node:zlib';

import {
  ARCHIVE_LIMITS,
  ArchiveTooLargeError,
  baseName,
  expandFiles,
  extensionOf,
} from './archive';

function zip(entries: Record<string, Buffer | string>): Buffer {
  const archive = new AdmZip();
  for (const [name, content] of Object.entries(entries)) {
    archive.addFile(
      name,
      Buffer.isBuffer(content) ? content : Buffer.from(content),
    );
  }
  return archive.toBuffer();
}

describe('expandFiles', () => {
  it('opens zips, and zips inside them, skipping what macOS adds', () => {
    const inner = zip({ 'b.zwo': '<workout_file/>' });
    const outer = zip({
      'folder/a.mrc': 'mrc',
      'nested.zip': inner,
      '__MACOSX/folder/._a.mrc': 'resource fork',
      'folder/.DS_Store': 'x',
    });
    const paths = [
      ...expandFiles([
        { path: 'export.zip', bytes: outer },
        { path: 'loose.erg', bytes: Buffer.from('erg') },
      ]),
    ].map((file) => file.path);

    expect(paths).toEqual([
      'export.zip/folder/a.mrc',
      'export.zip/nested.zip/b.zwo',
      'loose.erg',
    ]);
  });

  it('refuses an archive larger than the limit before inflating it', () => {
    const bomb = zip({ 'zeros.bin': Buffer.alloc(1024 * 1024) });
    const files = expandFiles([{ path: 'bomb.zip', bytes: bomb }], {
      files: 0,
      bytes: ARCHIVE_LIMITS.bytes - 1000,
    });
    expect(() => [...files]).toThrow(ArchiveTooLargeError);
  });

  it('opens a Garmin export its owner zipped again', () => {
    const backup = zip({ 'settings.fit': 'fit' });
    const garmin = zip({
      'DI-Connect-Device/backups.zip': zip({ 'watch.bak': backup }),
    });
    const files = [
      ...expandFiles([{ path: 'mine.zip', bytes: zip({ 'g.zip': garmin }) }]),
    ];
    expect(files.map((f) => f.path)).toEqual([
      'mine.zip/g.zip/DI-Connect-Device/backups.zip/watch.bak/settings.fit',
    ]);
  });

  it('refuses zips nested deeper than the limit', () => {
    let nested = zip({ 'a.zwo': 'x' });
    for (let depth = 0; depth < ARCHIVE_LIMITS.depth + 1; depth++) {
      nested = zip({ 'inner.zip': nested });
    }
    expect(() => [
      ...expandFiles([{ path: 'deep.zip', bytes: nested }]),
    ]).toThrow(ArchiveTooLargeError);
  });

  it('inflates gzipped files, and refuses one past the limit', () => {
    const gz = gzipSync(Buffer.from('<workout_file/>'));
    const [file] = [...expandFiles([{ path: 'a/vo2.zwo.gz', bytes: gz }])];
    expect(file.path).toBe('a/vo2.zwo');
    expect(file.bytes.toString()).toBe('<workout_file/>');

    const big = gzipSync(Buffer.alloc(64 * 1024));
    const files = expandFiles([{ path: 'big.fit.gz', bytes: big }], {
      files: 0,
      bytes: ARCHIVE_LIMITS.bytes - 1000,
    });
    expect(() => [...files]).toThrow(ArchiveTooLargeError);
  });

  it('passes a broken zip on, for the adapter to report', () => {
    const broken = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from('not really a zip'),
    ]);
    const files = [...expandFiles([{ path: 'broken.zip', bytes: broken }])];
    expect(files.map((f) => f.path)).toEqual(['broken.zip']);
  });

  it('reads the rest of a zip when one entry is damaged', () => {
    const outer = zip({ 'a.zwo': 'aaaaaaaaaaaaaaaaaaaa', 'b.zwo': 'ok' });
    // Corrupt a.zwo's compressed data, as a truncated download does
    const at = outer.indexOf(Buffer.from('a.zwo')) + 'a.zwo'.length;
    outer.fill(0xff, at, at + 4);
    const files = [...expandFiles([{ path: 'export.zip', bytes: outer }])];
    expect(files.map((f) => [f.path, f.bytes.toString()])).toEqual([
      ['export.zip/a.zwo', ''],
      ['export.zip/b.zwo', 'ok'],
    ]);
  });
});

describe('file names', () => {
  it('reads extensions and base names from paths', () => {
    expect(extensionOf('export.zip/Bike/SST 3x10.ZWO')).toBe('zwo');
    expect(extensionOf('README')).toBe('');
    expect(baseName('export.zip/Bike/SST 3x10.zwo')).toBe('SST 3x10');
  });
});

describe('expandFiles with a name listed twice', () => {
  it('opens the zip and keeps one copy of the file', () => {
    // fflate cannot write a duplicate: rename b.fit to a.fit in its headers
    const bytes = Buffer.from(
      zipSync(
        { 'a.fit': strToU8('first'), 'b.fit': strToU8('second') },
        { level: 0 },
      ),
    );
    let at = bytes.indexOf('b.fit');
    while (at !== -1) {
      bytes.write('a.fit', at);
      at = bytes.indexOf('b.fit', at);
    }
    expect(() => new AdmZip(bytes).getEntries()).toThrow(/Duplicate/);

    const files = [...expandFiles([{ path: 'tp.zip', bytes }])];

    expect(files.map((file) => file.path)).toEqual(['tp.zip/a.fit']);
    expect(files[0].bytes.toString()).toBe('second');
  });
});
