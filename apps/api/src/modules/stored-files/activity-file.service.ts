import { createHash, randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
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
const BUCKET_TIMEOUT_MS = 10_000;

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
        `Original file of activity ${eventActivityId} not kept: ${message(error)}`,
      );
    }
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
          this.logger.error(`Object ${key} left behind: ${message(cleanup)}`),
        );
      throw error;
    }
  }
}

/** An unreachable bucket fails with an empty message, and only a code */
const message = (error: unknown) =>
  error instanceof Error
    ? error.message || (error as NodeJS.ErrnoException).code || error.name
    : String(error);
