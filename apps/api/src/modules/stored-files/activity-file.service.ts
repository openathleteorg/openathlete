import { NoSuchKey } from '@aws-sdk/client-s3';
import { createHash, randomUUID } from 'node:crypto';

import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type {
  ActivityFileFormat,
  ConnectorProvider,
} from '@openathlete/database';
import type { ApiEnvSchemaType } from '@openathlete/shared';

import type { ActivityParseResult } from 'src/modules/core/helpers/activity-parser.interface';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { StorageService } from './storage.service';

/** Apart from the images: the nightly cleanup of each lists its own objects */
export const ACTIVITY_FILE_KEY_PREFIX = 'activity-files/';

/** One call to the bucket waits this long at most, retries included */
export const BUCKET_TIMEOUT_MS = 10_000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** An object without its row for that long is not an upload under way */
const ORPHAN_GRACE_MS = DAY_MS;

/** What one request to the bucket deletes at most */
const EXPIRED_BATCH = 1000;

export type OriginalFile = {
  bytes: ArrayBuffer | Uint8Array;
  format: ActivityFileFormat;
  /** Who sent it; null when the athlete uploaded it */
  source: ConnectorProvider | null;
  /**
   * What the parser read of a provider's file. It throws on some broken files
   * and reads nothing from others: a truncated download is not an original,
   * and would take the place of the good one. Uploads are refused earlier.
   */
  parsed?: ActivityParseResult;
};

/** A strength session has no samples, but its FIT states what it is */
const isReadable = ({ fit, stream }: ActivityParseResult) =>
  !!fit || Object.keys(stream).length > 0;

/**
 * The files activities were imported from, kept in the bucket when the
 * instance turned it on (KEEP_ACTIVITY_FILES).
 */
@Injectable()
export class ActivityFileService {
  private readonly logger = new Logger(ActivityFileService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
  ) {}

  /**
   * Keeps the file of an activity already saved. Never throws: an import
   * does not fail because of the bucket, the activity goes without its file.
   * An activity keeps the first file it got.
   */
  async keep(eventActivityId: number, file: OriginalFile): Promise<void> {
    if (
      this.config.get('KEEP_ACTIVITY_FILES') !== true ||
      !this.storage.isEnabled() ||
      (file.parsed && !isReadable(file.parsed))
    ) {
      return;
    }
    try {
      const kept = await this.prisma.activityFile.findUnique({
        where: { eventActivityId },
        select: { activityFileId: true },
      });
      if (!kept) await this.store(eventActivityId, file);
    } catch (error) {
      this.logger.error(
        `Original file of activity ${eventActivityId} not kept: ${bucketErrorMessage(error)}`,
      );
    }
  }

  /** The format of an activity's original file, when there is one to download */
  async formatOf(eventId: number): Promise<ActivityFileFormat | null> {
    if (!this.storage.isEnabled()) return null;
    const file = await this.prisma.activityFile.findFirst({
      where: { activity: { eventId } },
      select: { format: true },
    });
    return file?.format ?? null;
  }

  /** The caller checks that the user may read the activity */
  async open(eventId: number) {
    const file = this.storage.isEnabled()
      ? await this.prisma.activityFile.findFirst({
          where: { activity: { eventId } },
          select: { key: true, format: true, size: true },
        })
      : null;
    if (!file)
      throw new NotFoundException('No original file for this activity');
    try {
      return {
        body: await this.storage.get(file.key),
        format: file.format,
        size: file.size,
      };
    } catch (error) {
      // A deletion that timed out may still have reached the bucket
      if (error instanceof NoSuchKey) {
        throw new NotFoundException('No original file for this activity');
      }
      throw error;
    }
  }

  /**
   * Deletes the object of an event's activity, before the caller deletes the
   * rows. Throws when the bucket fails: the activity then stays, and its
   * deletion can be tried again. Without a bucket the rows go alone.
   */
  async deleteObject(eventId: number): Promise<void> {
    if (!this.storage.isEnabled()) return;
    const file = await this.prisma.activityFile.findFirst({
      where: { activity: { eventId } },
      select: { key: true },
    });
    if (!file) return;
    await this.storage.delete(
      [file.key],
      AbortSignal.timeout(BUCKET_TIMEOUT_MS),
    );
  }

  /**
   * Deletes the files kept for longer than the instance wants, counted from
   * when they were stored: an old activity imported today keeps its file for
   * the whole time. The object first, as everywhere: when the bucket fails,
   * the rows still tell the keys and the next night tries again. Runs even
   * when KEEP_ACTIVITY_FILES is off, for the files kept before.
   */
  async deleteExpired(now = new Date()): Promise<number> {
    const days = this.config.get('ACTIVITY_FILE_RETENTION_DAYS');
    if (!days || !this.storage.isEnabled()) return 0;
    const expired = await this.prisma.activityFile.findMany({
      where: { createdAt: { lt: new Date(now.getTime() - days * DAY_MS) } },
      select: { activityFileId: true, key: true },
    });
    for (let i = 0; i < expired.length; i += EXPIRED_BATCH) {
      const batch = expired.slice(i, i + EXPIRED_BATCH);
      await this.storage.delete(batch.map((file) => file.key));
      await this.prisma.activityFile.deleteMany({
        where: {
          activityFileId: { in: batch.map((file) => file.activityFileId) },
        },
      });
    }
    if (expired.length > 0) {
      this.logger.log(`Deleted ${expired.length} expired activity file(s)`);
    }
    return expired.length;
  }

  /**
   * Deletes the objects no row knows: an activity deleted during its upload,
   * an account deleted from the CLI. Runs even when KEEP_ACTIVITY_FILES is
   * off, for the files kept before.
   */
  async deleteOrphans(now = new Date()): Promise<number> {
    if (!this.storage.isEnabled()) return 0;
    const before = new Date(now.getTime() - ORPHAN_GRACE_MS);
    const known = new Set(
      (await this.prisma.activityFile.findMany({ select: { key: true } })).map(
        (file) => file.key,
      ),
    );
    const orphans: string[] = [];
    for await (const object of this.storage.list(ACTIVITY_FILE_KEY_PREFIX)) {
      if (
        !known.has(object.key) &&
        object.lastModified &&
        object.lastModified < before
      ) {
        orphans.push(object.key);
      }
    }
    if (orphans.length === 0) return 0;
    await this.storage.delete(orphans);
    this.logger.log(`Deleted ${orphans.length} orphan activity file(s)`);
    return orphans.length;
  }

  /**
   * The object first: a row never points at a missing file. Without its row
   * (activity deleted meanwhile, same file imported twice at once) the
   * object is taken back.
   */
  private async store(eventActivityId: number, file: OriginalFile) {
    const body = Buffer.from(file.bytes as Uint8Array);
    const key = `${ACTIVITY_FILE_KEY_PREFIX}${randomUUID()}`;
    await this.storage.put(
      key,
      body,
      'application/octet-stream',
      AbortSignal.timeout(BUCKET_TIMEOUT_MS),
    );
    try {
      await this.prisma.activityFile.create({
        data: {
          key,
          format: file.format,
          size: body.length,
          sha256: createHash('sha256').update(body).digest('hex'),
          source: file.source,
          eventActivityId,
        },
      });
    } catch (error) {
      await this.storage
        .delete([key], AbortSignal.timeout(BUCKET_TIMEOUT_MS))
        .catch((cleanup) =>
          this.logger.error(
            `Object ${key} left behind: ${bucketErrorMessage(cleanup)}`,
          ),
        );
      throw error;
    }
  }
}

/** An unreachable bucket fails with an empty message, and only a code */
export const bucketErrorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message || (error as NodeJS.ErrnoException).code || error.name
    : String(error);
