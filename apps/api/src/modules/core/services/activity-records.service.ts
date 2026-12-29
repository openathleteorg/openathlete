import { Injectable } from '@nestjs/common';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { computeRecords } from '../helpers/record';
import { isPlausibleRecord } from '../helpers/record-plausibility';
import { STREAM_SELECT, readStream } from '../helpers/stored-stream';

/**
 * Bump when computeRecords or its plausibility filter changes: activities
 * computed with an older version are recomputed in the background
 * (RecordsBackfillService).
 */
export const RECORDS_VERSION = 7;

@Injectable()
export class ActivityRecordsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Replaces the records of an activity with ones from its current stream. */
  async refresh(eventActivityId: number): Promise<number> {
    const activity = await this.prisma.eventActivity.findUnique({
      where: { eventActivityId },
      select: {
        ...STREAM_SELECT,
        sport: true,
        event: { select: { athleteId: true, startDate: true } },
      },
    });
    if (!activity) return 0;
    const { athleteId, startDate } = activity.event;
    const stream = athleteId ? await readStream(activity) : null;
    const records =
      stream && athleteId
        ? computeRecords(stream, activity.sport).filter((record) =>
            isPlausibleRecord(record, activity.sport),
          )
        : [];

    await this.prisma.$transaction(async (tx) => {
      // The pipeline and the backfill can refresh the same activity at once
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7137, ${eventActivityId}::int)`;
      await tx.record.deleteMany({ where: { eventActivityId } });
      if (records.length > 0 && athleteId) {
        await tx.record.createMany({
          data: records.map((record) => ({
            ...record,
            eventActivityId,
            athleteId,
            date: startDate,
          })),
        });
      }
      await tx.eventActivity.update({
        where: { eventActivityId },
        data: { recordsVersion: RECORDS_VERSION },
      });
    });
    return records.length;
  }
}
