import { Prisma, StoredStream } from '@openathlete/database';
import type {
  ActivityStream,
  CompressedActivityStream,
} from '@openathlete/shared';

import { uncompressActivityStream } from './activity-stream';
import { packStream, sha256Of, unpackStream } from './stream-codec';

/** What a query selects for readStream() */
export const STREAM_SELECT = { stream: true, storedStream: true } as const;

/**
 * Both places a recording can be in. `storedStream` is required, so a query
 * that forgets it does not compile rather than finding no recording.
 */
export interface StreamRow {
  stream: Prisma.JsonValue | null;
  storedStream: StoredStream | null;
}

/** Activities that have a recording, wherever it is */
export const HAS_STREAM: Prisma.EventActivityWhereInput = {
  OR: [{ stream: { not: Prisma.DbNull } }, { storedStream: { isNot: null } }],
};

/** Whether the activity aliased `alias` recorded a channel */
export function hasChannelSql(alias: string, channel: string): Prisma.Sql {
  const activity = Prisma.raw(alias);
  return Prisma.sql`(CASE
    WHEN ${activity}.stream IS NULL THEN EXISTS (
      SELECT 1 FROM activity_stream s
      WHERE s.event_activity_id = ${activity}.event_activity_id
        AND ${channel} = ANY(s.channels))
    ELSE jsonb_typeof(${activity}.stream) = 'object'
      AND jsonb_exists(${activity}.stream, ${channel})
    END)`;
}

type ObjectReader = (key: string, sha256: string) => Promise<Uint8Array>;
let readObject: ObjectReader | undefined;

/** Set at startup on an instance that keeps old recordings in a bucket */
export function setStreamObjectReader(reader: ObjectReader | undefined) {
  readObject = reader;
}

export const hasStream = (row: StreamRow): boolean =>
  row.stream !== null || !!row.storedStream;

/** The channels of a recording, without unpacking it */
export function streamChannels({ stream, storedStream }: StreamRow): string[] {
  if (stream !== null)
    return typeof stream === 'object' && !Array.isArray(stream)
      ? Object.keys(stream)
      : [];
  return storedStream?.channels ?? [];
}

/**
 * The recording of an activity, or null without one. The JSON column wins
 * when it is set: whoever writes the packed row empties it, so a value there
 * was written later, by a container of the previous release.
 */
export async function readStream({
  stream,
  storedStream,
}: StreamRow): Promise<ActivityStream | null> {
  if (stream !== null)
    return uncompressActivityStream(
      stream as unknown as CompressedActivityStream,
    );
  if (!storedStream) return null;
  const { data, objectKey, sha256, format, eventActivityId } = storedStream;
  if (data) return unpackStream(data, format);
  if (!objectKey || !readObject)
    throw new Error(
      `The recording of activity ${eventActivityId} is in a bucket this instance has no access to`,
    );
  const object = await readObject(objectKey, sha256);
  if (sha256Of(object) !== sha256)
    throw new Error(`The recording of activity ${eventActivityId} is damaged`);
  return unpackStream(object, format);
}

/** What to write to create an activity with its recording */
export async function createStream(recording: CompressedActivityStream) {
  return {
    storedStream: {
      create: await packStream(uncompressActivityStream(recording)),
    },
  };
}

/**
 * What to write to replace the recording of an activity, wherever it was:
 * always here, never straight to the bucket, so that no import depends on it.
 */
export async function replaceStream(recording: CompressedActivityStream) {
  const packed = await packStream(uncompressActivityStream(recording));
  return {
    stream: Prisma.DbNull,
    storedStream: {
      upsert: {
        create: packed,
        update: { ...packed, objectKey: null, writtenAt: new Date() },
      },
    },
  };
}
