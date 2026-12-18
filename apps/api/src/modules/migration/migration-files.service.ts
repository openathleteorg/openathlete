import { copyFile, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

import { Injectable } from '@nestjs/common';

import { StorageService } from 'src/modules/stored-files/storage.service';

/** A file the upload wrote to the temporary folder */
export interface UploadedTempFile {
  name: string;
  path: string;
  size: number;
}

/** Where one uploaded file is kept */
export interface KeptFile {
  /** The name the user's file had */
  name: string;
  /** Object key in the bucket, or file name in the local folder */
  key: string;
  size: number;
  where: 'bucket' | 'local';
}

/**
 * Keeps the uploaded exports until the import is done, and longer when we
 * could not read them, so that a maintainer can adapt the importer.
 *
 * In the instance's bucket when S3 is configured (the hosted instance, where
 * the worker runs in another container). Otherwise in a local folder: a
 * self-hosted instance runs its jobs in the API container, which wrote it.
 */
@Injectable()
export class MigrationFilesService {
  constructor(private readonly storage: StorageService) {}

  private localFolder(): string {
    return join(tmpdir(), 'openathlete-migration');
  }

  /**
   * Keeps the files the upload wrote to a temporary folder, one at a time:
   * a large export is never held in memory whole
   */
  async keep(
    migrationImportId: number,
    files: UploadedTempFile[],
  ): Promise<KeptFile[]> {
    const kept: KeptFile[] = [];
    for (const [index, file] of files.entries()) {
      // Our own key: the user's file name never becomes a path
      const key = `migration/${migrationImportId}/${index}`;
      if (this.storage.isEnabled()) {
        await this.storage.put(
          key,
          await readFile(file.path),
          'application/octet-stream',
        );
        kept.push({ name: file.name, key, size: file.size, where: 'bucket' });
      } else {
        await mkdir(join(this.localFolder(), String(migrationImportId)), {
          recursive: true,
        });
        await copyFile(file.path, this.localPath(key));
        kept.push({ name: file.name, key, size: file.size, where: 'local' });
      }
    }
    return kept;
  }

  async read(file: KeptFile): Promise<Buffer> {
    if (file.where === 'bucket') {
      return streamToBuffer(await this.storage.get(file.key));
    }
    return readFile(this.localPath(file.key));
  }

  async remove(files: KeptFile[]): Promise<void> {
    await removeKeptFiles(this.storage, files);
  }

  private localPath(key: string): string {
    return localUploadPath(key);
  }
}

/** migration/<id>/<index>, under the local upload folder */
function localUploadPath(key: string): string {
  const [, id, index] = key.split('/');
  return join(tmpdir(), 'openathlete-migration', id, index);
}

/** The kept files of an import, from its JSON column */
export function keptFilesOf(files: unknown): KeptFile[] {
  return Array.isArray(files) ? (files as KeptFile[]) : [];
}

/**
 * Deletes kept uploads. A function, not only a method, for the account
 * deletion, which cannot depend on this module
 */
export async function removeKeptFiles(
  storage: StorageService | undefined,
  files: KeptFile[],
): Promise<void> {
  const inBucket = files.filter((file) => file.where === 'bucket');
  if (inBucket.length > 0 && storage?.isEnabled()) {
    await storage.delete(inBucket.map((file) => file.key));
  }
  for (const file of files.filter((f) => f.where === 'local')) {
    await rm(localUploadPath(file.key), { force: true });
  }
}

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
