import { NoSuchKey } from '@aws-sdk/client-s3';
import { PassThrough, Writable, addAbortSignal } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import { finished, pipeline } from 'node:stream/promises';
import { ZipFile } from 'yazl';

import { Injectable, Logger } from '@nestjs/common';

import type { OriginalFilesSummaryDto } from '@openathlete/shared';

import { fitFileName } from 'src/modules/core/helpers/activity-file-name';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { BUCKET_TIMEOUT_MS, bucketErrorMessage } from './activity-file.service';
import { StorageService } from './storage.service';

/** The user's own activities, not those of the athletes they coach */
const ownedBy = (userId: number) => ({
  activity: { event: { athlete: { userId } } },
});

/**
 * Every original file of an account, as one ZIP: the part of the account
 * export (GDPR right to data portability) that does not fit in its JSON.
 */
@Injectable()
export class ActivityFileExportService {
  private readonly logger = new Logger(ActivityFileExportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** What the archive would hold; nothing without a bucket to read */
  async summary(userId: number): Promise<OriginalFilesSummaryDto> {
    if (!this.storage.isEnabled()) return { count: 0, size: 0 };
    const { _count, _sum } = await this.prisma.activityFile.aggregate({
      where: ownedBy(userId),
      _count: true,
      _sum: { size: true },
    });
    return { count: _count, size: _sum.size ?? 0 };
  }

  /**
   * Writes the archive to the response, one file in memory at a time however
   * long the history is.
   *
   * The 200 leaves with the first file: from then on, a failing bucket can
   * only cut the connection. It is cut on the first file too, so that a
   * download fails in one way, and never looks complete.
   * A file the bucket lost would fail every attempt: it is left out, and
   * `missing.txt` names it.
   */
  async write(userId: number, response: Writable): Promise<void> {
    const zip = new ZipFile();
    const sent = pipeline(zip.outputStream, response);
    // Awaited below; until then, a rejection must not count as unhandled
    sent.catch(() => undefined);
    try {
      const missing: string[] = [];
      for (const { key, name } of await this.files(userId)) {
        const bytes = await this.read(key);
        if (!bytes) {
          missing.push(name);
          continue;
        }
        // yazl holds on to every entry until the end: a PassThrough lets go of
        // its bytes once read, where Readable.from([bytes]) would keep them
        const entry = new PassThrough();
        entry.end(bytes);
        // No `mtime` from the activity: yazl throws out of reach of this `try`,
        // which stops the API, on a date before 1970. The name has the date.
        zip.addReadStream(entry, name);
        // The next file waits until the client took this one. `sent` ends the
        // wait when the client leaves: the entry would never be read.
        await Promise.race([finished(entry), sent]);
      }
      if (missing.length) {
        zip.addBuffer(
          Buffer.from(
            `These files could not be found in the storage:\n${missing.join('\n')}\n`,
          ),
          'missing.txt',
        );
      }
      zip.end();
      await sent;
    } catch (error) {
      // The user closed the page: nothing failed
      if (response.destroyed) return;
      this.logger.error(
        `Original files of user ${userId} not exported: ${bucketErrorMessage(error)}`,
      );
      response.destroy();
    }
  }

  private async files(userId: number) {
    const files = await this.prisma.activityFile.findMany({
      where: ownedBy(userId),
      select: {
        key: true,
        format: true,
        activity: {
          select: {
            event: { select: { eventId: true, name: true, startDate: true } },
          },
        },
      },
      orderBy: { activity: { event: { startDate: 'asc' } } },
    });
    return files.map(({ key, format, activity: { event } }) => ({
      key,
      // The id tells two runs of a day apart, and finds the event in the JSON
      name: fitFileName(event).replace(
        /\.fit$/,
        `-${event.eventId}.${format.toLowerCase()}`,
      ),
    }));
  }

  /** The whole file, so that a slow client never looks like a slow bucket */
  private async read(key: string): Promise<Buffer | null> {
    const signal = AbortSignal.timeout(BUCKET_TIMEOUT_MS);
    try {
      const body = await this.storage.get(key, signal);
      return await buffer(addAbortSignal(signal, body));
    } catch (error) {
      if (error instanceof NoSuchKey) return null;
      throw error;
    }
  }
}
