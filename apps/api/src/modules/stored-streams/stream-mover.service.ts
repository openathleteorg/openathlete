import { randomBytes } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { Prisma } from '@openathlete/database';
import type {
  ActivityStream,
  CompressedActivityStream,
} from '@openathlete/shared';

import { uncompressActivityStream } from '../core/helpers/activity-stream';
import {
  PackedStream,
  packStream,
  streamDifference,
  unpackStream,
} from '../core/helpers/stream-codec';
import { PrismaService } from '../prisma/services/prisma.service';
import { StreamBucketsService } from './stream-buckets.service';

/** Recordings of older activities belong in the bucket */
const HOT_DAYS = 90;
/** A recording just written may still be processed */
const SETTLED_HOURS = 48;
const CONCURRENCY = 8;
/** Consecutive failures that stop a run: the bucket or the database is down */
const MAX_FAILURES = 20;
const BATCH_SIZE = 200;

export interface MoveResult {
  moved: number;
  /** Written again meanwhile: the next run takes them */
  changed: number;
  failed: number;
}

/** The recording was written again since it was read */
class ChangedError extends Error {}

/**
 * Moves recordings between the old JSON column, the packed table and the
 * buckets. Nothing is erased before its replacement was read back, and
 * nothing is replaced if it changed since it was read.
 */
@Injectable()
export class StreamMoverService {
  private readonly logger = new Logger(StreamMoverService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly buckets: StreamBucketsService,
  ) {}

  /** Moves the packed recordings of old activities to the bucket */
  offload(until: { limit?: number; deadline?: Date } = {}) {
    return this.each(
      until,
      (after) => this.prisma.$queryRaw<{ id: number }[]>`
        SELECT s.event_activity_id AS id
        FROM activity_stream s
        JOIN event_activity a USING (event_activity_id)
        JOIN event e USING (event_id)
        WHERE s.event_activity_id > ${after}
          AND s.data IS NOT NULL
          AND s.written_at < (now() AT TIME ZONE 'UTC') - make_interval(hours => ${SETTLED_HOURS}::int)
          AND e.start_date < (now() AT TIME ZONE 'UTC') - make_interval(days => ${HOT_DAYS}::int)
        ORDER BY s.event_activity_id
        LIMIT ${BATCH_SIZE}`,
      (id) => this.offloadOne(id),
    );
  }

  /**
   * Empties the JSON column: old activities go to the bucket when there is
   * one, the others to the packed table.
   */
  emptyColumn(until: { limit?: number; deadline?: Date } = {}) {
    return this.each(
      until,
      (after) => this.prisma.$queryRaw<{ id: number }[]>`
        SELECT event_activity_id AS id FROM event_activity
        WHERE event_activity_id > ${after} AND stream IS NOT NULL
        ORDER BY event_activity_id
        LIMIT ${BATCH_SIZE}`,
      (id) => this.emptyColumnOne(id),
    );
  }

  /** Brings recordings back from the bucket to the packed table */
  bringBack(until: { limit?: number; deadline?: Date } = {}) {
    return this.each(
      until,
      (after) => this.prisma.$queryRaw<{ id: number }[]>`
        SELECT event_activity_id AS id FROM activity_stream
        WHERE event_activity_id > ${after} AND object_key IS NOT NULL
        ORDER BY event_activity_id
        LIMIT ${BATCH_SIZE}`,
      (id) => this.bringBackOne(id),
    );
  }

  /** What is wrong with a random sample of the objects, in both buckets */
  async check(sample: number): Promise<{ read: number; faults: string[] }> {
    const rows = await this.prisma.$queryRaw<{ key: string; sha256: string }[]>`
      SELECT object_key AS key, sha256 FROM activity_stream
      WHERE object_key IS NOT NULL
      ORDER BY random() LIMIT ${sample}`;
    const faults: string[] = [];
    await inParallel(rows, async ({ key, sha256 }) => {
      faults.push(...(await this.buckets.faults(key, sha256)));
    });
    return { read: rows.length, faults };
  }

  /** How many recordings each place holds */
  async count(): Promise<Record<'column' | 'table' | 'bucket', number>> {
    const [row] = await this.prisma.$queryRaw<
      Record<'column' | 'table' | 'bucket', number>[]
    >`
      SELECT
        (SELECT count(*)::int FROM event_activity WHERE stream IS NOT NULL) AS "column",
        (SELECT count(*)::int FROM activity_stream WHERE data IS NOT NULL) AS "table",
        (SELECT count(*)::int FROM activity_stream WHERE object_key IS NOT NULL) AS "bucket"`;
    return row;
  }

  /** Deletes the objects nothing refers to any more, once their time is up */
  async collectGarbage(): Promise<number> {
    let deleted = 0;
    for (;;) {
      const count = await this.prisma.$transaction(
        async (tx) => {
          const rows = await tx.$queryRaw<{ key: string }[]>`
            SELECT object_key AS key FROM stream_object_garbage
            WHERE delete_after < (now() AT TIME ZONE 'UTC')
            ORDER BY delete_after
            LIMIT 1000 FOR UPDATE SKIP LOCKED`;
          if (!rows.length) return 0;
          const objectKey = { in: rows.map(({ key }) => key) };
          // Never expected, but deleting is for good
          const used = await tx.storedStream.count({ where: { objectKey } });
          if (used)
            throw new Error(`${used} recordings to delete are still in use`);
          await this.buckets.delete(objectKey.in);
          await tx.streamObjectGarbage.deleteMany({ where: { objectKey } });
          return rows.length;
        },
        { timeout: 60_000 },
      );
      if (!count) return deleted;
      deleted += count;
    }
  }

  private async offloadOne(id: number): Promise<void> {
    const row = await this.prisma.storedStream.findUnique({
      where: { eventActivityId: id },
    });
    if (!row?.data) throw new ChangedError();
    // Reads it whole before trusting it
    await unpackStream(row.data, row.format);
    const { sha256 } = row;
    const objectKey = await this.upload(id, { data: row.data, sha256 });
    await this.prisma.$transaction(async (tx) => {
      await this.confirmUpload(tx, objectKey);
      const { count } = await tx.storedStream.updateMany({
        where: { eventActivityId: id, sha256, data: { not: null } },
        data: { data: null, objectKey },
      });
      if (!count) throw new ChangedError();
    });
  }

  private async emptyColumnOne(id: number): Promise<void> {
    const [row] = await this.prisma.$queryRaw<
      { stream: CompressedActivityStream; version: string; old: boolean }[]
    >`
      SELECT a.stream, a.xmin::text AS version,
        e.start_date < (now() AT TIME ZONE 'UTC') - make_interval(days => ${HOT_DAYS}::int) AS old
      FROM event_activity a JOIN event e USING (event_id)
      WHERE a.event_activity_id = ${id} AND a.stream IS NOT NULL`;
    if (!row) throw new ChangedError();

    const original: ActivityStream = uncompressActivityStream(row.stream);
    const packed = await packStream(original);
    const difference = streamDifference(
      original,
      await unpackStream(packed.data, packed.format),
    );
    if (difference) throw new Error(`Packing would change it: ${difference}`);

    const objectKey =
      row.old && this.buckets.isEnabled()
        ? await this.upload(id, packed)
        : null;
    const place = { ...packed, ...(objectKey && { data: null, objectKey }) };
    await this.prisma.$transaction(async (tx) => {
      if (objectKey) await this.confirmUpload(tx, objectKey);
      const emptied = await tx.$executeRaw`
        UPDATE event_activity SET stream = NULL
        WHERE event_activity_id = ${id}
          AND xmin::text = ${row.version} AND stream IS NOT NULL`;
      if (!emptied) throw new ChangedError();
      // A packed row under a JSON value is older than it
      await tx.storedStream.upsert({
        where: { eventActivityId: id },
        create: { eventActivityId: id, ...place },
        update: { objectKey: null, ...place, writtenAt: new Date() },
      });
    });
  }

  private async bringBackOne(id: number): Promise<void> {
    const row = await this.prisma.storedStream.findUnique({
      where: { eventActivityId: id },
    });
    if (!row?.objectKey) throw new ChangedError();
    const { objectKey, sha256 } = row;
    const data = new Uint8Array(await this.buckets.read(objectKey, sha256));
    const { count } = await this.prisma.storedStream.updateMany({
      where: { eventActivityId: id, objectKey },
      data: { data, objectKey: null },
    });
    if (!count) throw new ChangedError();
  }

  /**
   * Uploads under a key never used before, first noted as garbage: if this
   * stops before confirmUpload(), the object is deleted a day later.
   */
  private async upload(
    id: number,
    { data, sha256 }: Pick<PackedStream, 'data' | 'sha256'>,
  ): Promise<string> {
    const objectKey = `streams/v1/${id}/${sha256}-${randomBytes(4).toString('hex')}`;
    await this.prisma.streamObjectGarbage.create({
      data: { objectKey, deleteAfter: new Date(Date.now() + 24 * 3600_000) },
    });
    await this.buckets.write(objectKey, data, sha256);
    return objectKey;
  }

  private async confirmUpload(tx: Prisma.TransactionClient, objectKey: string) {
    const { count } = await tx.streamObjectGarbage.deleteMany({
      where: { objectKey },
    });
    if (!count) throw new Error(`${objectKey} was already collected`);
  }

  private async each(
    { limit = Infinity, deadline }: { limit?: number; deadline?: Date },
    next: (after: number) => Promise<{ id: number }[]>,
    move: (id: number) => Promise<void>,
  ): Promise<MoveResult> {
    const result: MoveResult = { moved: 0, changed: 0, failed: 0 };
    let after = 0;
    let taken = 0;
    let failures = 0;
    while (taken < limit && !(deadline && new Date() > deadline)) {
      const batch = (await next(after)).slice(0, limit - taken);
      if (!batch.length) break;
      after = batch[batch.length - 1].id;
      taken += batch.length;
      await inParallel(batch, async ({ id }) => {
        if (failures >= MAX_FAILURES) return;
        try {
          await move(id);
          result.moved++;
          failures = 0;
        } catch (error) {
          if (error instanceof ChangedError) {
            result.changed++;
            return;
          }
          result.failed++;
          failures++;
          this.logger.error(
            `Recording of activity ${id} not moved: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      });
      if (failures >= MAX_FAILURES)
        throw new Error(
          `Stopped after ${failures} failures in a row (${result.moved} moved)`,
        );
    }
    return result;
  }
}

async function inParallel<T>(items: T[], run: (item: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let item = queue.shift(); item; item = queue.shift())
        await run(item);
    }),
  );
}
