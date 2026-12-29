import AdmZip from 'adm-zip';
import { unzipSync } from 'fflate';
import { constants as bufferConstants } from 'node:buffer';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

/** A file of an upload, or of a zip inside it */
export interface UploadedFile {
  /** Path inside the upload: "export.zip/workouts/vo2.zwo" */
  path: string;
  bytes: Buffer;
}

/**
 * What an archive may hold once open: past this, it is refused. Files are
 * read one at a time and dropped, so the size bounds the work, not memory:
 * a Strava archive's gzipped recordings take three to four times their size
 */
export const ARCHIVE_LIMITS = {
  // A Garmin export of a few years holds 90,000: one small FIT per day of
  // monitoring, next to the recordings
  files: 500_000,
  /** Total uncompressed bytes */
  bytes: 4 * 1024 * 1024 * 1024,
  /**
   * Zips inside zips. A Garmin export holds zipped watch backups (.bak) in
   * its own zips, and its owner may have zipped it again
   */
  depth: 4,
};

export class ArchiveTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveTooLargeError';
  }
}

/**
 * Every file of an upload, zips opened (and the zips inside them), one at a
 * time so that a large export does not sit in memory twice. Sizes are read
 * from the zip's headers before anything is inflated, which stops a zip
 * bomb; nothing is written to disk, so entry paths cannot escape anywhere.
 */
export function* expandFiles(
  files: UploadedFile[],
  budget = { files: 0, bytes: 0 },
  depth = 0,
): Generator<UploadedFile> {
  for (const file of files) {
    if (isGzip(file.bytes)) {
      // Exporters gzip single files (activity.fit.gz): the size check comes
      // from the inflated output, capped to what is left of the budget
      const room = Math.min(
        Math.max(ARCHIVE_LIMITS.bytes - budget.bytes, 0),
        bufferConstants.MAX_LENGTH - 1,
      );
      let bytes: Buffer;
      try {
        bytes = gunzipSync(file.bytes, { maxOutputLength: room + 1 });
      } catch (error) {
        // By its code: the error comes from Node's realm, not the caller's
        if (
          (error as NodeJS.ErrnoException | null)?.code ===
          'ERR_BUFFER_TOO_LARGE'
        ) {
          throw new ArchiveTooLargeError('Too large once unzipped');
        }
        yield file;
        continue;
      }
      yield* expandFiles(
        [{ path: file.path.replace(/\.gz$/i, ''), bytes }],
        budget,
        depth + 1,
      );
      continue;
    }
    if (!isZip(file.bytes)) {
      count(budget, 1, file.bytes.length);
      yield file;
      continue;
    }
    if (depth >= ARCHIVE_LIMITS.depth) {
      throw new ArchiveTooLargeError(`Zips nested too deep: ${file.path}`);
    }
    let entries: ZipEntry[];
    try {
      entries = zipEntries(file.bytes);
    } catch {
      // A broken zip is reported like any unreadable file
      yield file;
      continue;
    }
    for (const entry of entries) {
      if (isNoise(entry.name)) continue;
      // Checked before inflating: the header's size is what it would take
      count(budget, 0, entry.size);
      let bytes: Buffer;
      try {
        bytes = entry.read();
      } catch {
        // One damaged entry (a truncated download) must not lose the rest:
        // it goes on empty, and the adapter reports it as unreadable
        bytes = Buffer.alloc(0);
      }
      budget.bytes -= entry.size;
      yield* expandFiles(
        [{ path: `${file.path}/${entry.name}`, bytes }],
        budget,
        depth + 1,
      );
    }
  }
}

interface ZipEntry {
  name: string;
  /** Uncompressed bytes, from the headers */
  size: number;
  read: () => Buffer;
}

function zipEntries(bytes: Buffer): ZipEntry[] {
  try {
    return new AdmZip(bytes)
      .getEntries()
      .filter((entry) => !entry.isDirectory)
      .map((entry) => ({
        name: entry.entryName,
        size: entry.header.size,
        read: () => entry.getData(),
      }));
  } catch {
    // adm-zip refuses a name listed twice (TrainingPeaks exports have some):
    // fflate keeps the last copy. Both copies count, so neither hides a bomb
    const sizes = new Map<string, number>();
    unzipSync(bytes, {
      filter: (entry) => {
        sizes.set(
          entry.name,
          (sizes.get(entry.name) ?? 0) + entry.originalSize,
        );
        return false;
      },
    });
    // shortcut: one pass over the zip per entry, fine for the few hundred
    // files of these exports; stream with fflate's Unzip if big ones show up
    return [...sizes]
      .filter(([name]) => !name.endsWith('/'))
      .map(([name, size]) => ({
        name,
        size,
        read: () =>
          Buffer.from(
            unzipSync(bytes, { filter: (entry) => entry.name === name })[name],
          ),
      }));
  }
}

function count(
  budget: { files: number; bytes: number },
  files: number,
  bytes: number,
) {
  budget.files += files;
  budget.bytes += bytes;
  if (budget.files > ARCHIVE_LIMITS.files) {
    throw new ArchiveTooLargeError('Too many files');
  }
  if (budget.bytes > ARCHIVE_LIMITS.bytes) {
    throw new ArchiveTooLargeError('Too large once unzipped');
  }
}

function isGzip(bytes: Buffer): boolean {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

function isZip(bytes: Buffer): boolean {
  return bytes.length > 4 && bytes.readUInt32LE(0) === 0x04034b50;
}

/** macOS and Windows leave these in the zips they make */
function isNoise(path: string): boolean {
  const name = path.split('/').pop() ?? '';
  return (
    path.startsWith('__MACOSX/') ||
    name.startsWith('._') ||
    name === '.DS_Store' ||
    name === 'Thumbs.db'
  );
}

export function contentHash(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 32);
}

export function extensionOf(path: string): string {
  const name = path.split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function baseName(path: string): string {
  const name = path.split('/').pop() ?? path;
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? name : name.slice(0, dot);
}
