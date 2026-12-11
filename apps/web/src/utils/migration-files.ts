import { type AsyncZippable, zip } from 'fflate';

import { MAX_MIGRATION_UPLOAD_FILES } from '@openathlete/shared';

/** A file of the selection, with its path inside a dropped folder */
export interface PickedFile {
  file: File;
  /** "strava_export/activities/123.fit.gz"; the file's name when loose */
  path: string;
}

/** One row of the selection: a file, or a whole folder */
export interface MigrationPick {
  name: string;
  size: number;
  files: PickedFile[];
  folder: boolean;
}

export const pickSize = (picks: MigrationPick[]) =>
  picks.reduce((sum, pick) => sum + pick.size, 0);

/** Loose files, one row each */
export function looseFiles(files: File[]): MigrationPick[] {
  return files.map((file) => ({
    name: file.name,
    size: file.size,
    files: [{ file, path: file.name }],
    folder: false,
  }));
}

/**
 * Files chosen through a folder picker, grouped by their top folder: the
 * browser gives each one its path (`webkitRelativePath`)
 */
export function folderFiles(files: File[]): MigrationPick[] {
  const groups = new Map<string, PickedFile[]>();
  for (const file of files) {
    const path = file.webkitRelativePath || file.name;
    const top = path.includes('/') ? path.split('/')[0] : '';
    groups.set(top, [...(groups.get(top) ?? []), { file, path }]);
  }
  return [...groups].flatMap(([name, picked]) =>
    name
      ? [
          {
            name,
            size: picked.reduce((sum, item) => sum + item.file.size, 0),
            files: picked,
            folder: true,
          },
        ]
      : looseFiles(picked.map((item) => item.file)),
  );
}

/** What was dropped: files, and folders read through their entries */
export async function droppedFiles(
  items: DataTransferItemList,
): Promise<MigrationPick[]> {
  const entries = Array.from(items)
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => !!entry);
  const picks: MigrationPick[] = [];
  for (const entry of entries) {
    const files = await readEntry(entry, '');
    if (entry.isDirectory) {
      picks.push({
        name: entry.name,
        size: files.reduce((sum, item) => sum + item.file.size, 0),
        files,
        folder: true,
      });
    } else {
      picks.push(...looseFiles(files.map((item) => item.file)));
    }
  }
  return picks;
}

async function readEntry(
  entry: FileSystemEntry,
  parent: string,
): Promise<PickedFile[]> {
  const path = parent ? `${parent}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    return [{ file, path }];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children: FileSystemEntry[] = [];
  // Each call gives a batch (100 in Chrome) until an empty one
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) break;
    children.push(...batch);
  }
  const nested = await Promise.all(
    children.map((child) => readEntry(child, path)),
  );
  return nested.flat();
}

/**
 * Sent as they are when they are a few loose files; zipped in the browser
 * otherwise (a folder, or more files than one upload takes), so that an
 * unzipped archive goes whole, paths and all
 */
export function needsZip(picks: MigrationPick[]): boolean {
  return (
    picks.some((pick) => pick.folder) ||
    picks.length > MAX_MIGRATION_UPLOAD_FILES
  );
}

/** Already compressed: storing them again saves nothing and takes time */
const STORED = /\.(zip|gz|fit|png|jpe?g|mp4|mov)$/i;

/**
 * One zip of the whole selection, paths kept.
 * shortcut: holds every file in memory, fine under the 512 MB upload
 * limit; stream it when direct uploads lift that limit
 */
export async function zipPicks(picks: MigrationPick[]): Promise<File> {
  const tree: AsyncZippable = {};
  for (const pick of picks) {
    for (const { file, path } of pick.files) {
      if (/(^|\/)(\.DS_Store|Thumbs\.db)$|(^|\/)__MACOSX\//.test(path)) {
        continue;
      }
      tree[path] = [
        new Uint8Array(await file.arrayBuffer()),
        { level: STORED.test(path) ? 0 : 6 },
      ];
    }
  }
  const bytes = await new Promise<Uint8Array>((resolve, reject) =>
    zip(tree, (error, data) => (error ? reject(error) : resolve(data))),
  );
  const name =
    picks.length === 1 && picks[0].folder
      ? `${picks[0].name}.zip`
      : 'export.zip';
  return new File([bytes as Uint8Array<ArrayBuffer>], name, {
    type: 'application/zip',
  });
}
