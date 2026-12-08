import { createHash } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  PayloadTooLargeException,
} from '@nestjs/common';

import { ConnectorProvider } from '@openathlete/database';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { hasStravaWriteScope } from '../../providers-sync/providers/strava.provider.service';
import { QueueService } from '../../queue/queue.service';

/** A ride of several hours at a sample a second stays well under this */
export const MAX_WORLD_FIT_BYTES = 5 * 1024 * 1024;

export interface WorldFitFile {
  buffer: Buffer;
}

/** ".FIT" at bytes 8 to 11 of the header: what every FIT file starts with */
const isFit = (bytes: Buffer) =>
  bytes.length > 14 && bytes.subarray(8, 12).toString('latin1') === '.FIT';

/**
 * A ride recorded in World, sent to the rider's own Strava when they ask.
 * The file is the one the game just saved as an activity; the sending is a
 * job, so the summary never waits for Strava.
 */
@Injectable()
export class WorldStravaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
  ) {}

  async send(
    userId: number,
    file: WorldFitFile | undefined,
    name: string,
  ): Promise<{ queued: true }> {
    if (!file?.buffer?.length || !isFit(file.buffer))
      throw new BadRequestException('FIT_INVALID');
    if (file.buffer.length > MAX_WORLD_FIT_BYTES)
      throw new PayloadTooLargeException('FIT_LIMIT');
    const account = await this.prisma.providerAccount.findFirst({
      where: {
        athlete: { userId },
        provider: ConnectorProvider.STRAVA,
        status: 'active',
      },
      select: { providerAccountId: true, scopes: true },
    });
    // Not connected, or connected before OpenAthlete asked to write: the
    // app sends the rider to connect again
    if (!account || !hasStravaWriteScope(account.scopes))
      throw new ConflictException({
        code: 'STRAVA_WRITE_SCOPE_REQUIRED',
        message: 'Connect Strava and allow uploading activities',
      });
    const hash = createHash('sha256').update(file.buffer).digest('hex');
    await this.queue.addStravaUploadJob({
      providerAccountId: account.providerAccountId,
      name,
      externalId: `openathlete-world-${hash.slice(0, 32)}`,
      fit: file.buffer.toString('base64'),
    });
    return { queued: true };
  }
}
