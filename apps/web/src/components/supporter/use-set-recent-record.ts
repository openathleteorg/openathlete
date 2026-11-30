import { useGetRecordsQuery } from '@/api/record';

import { ActivityEvent, RECORD_TYPE } from '@openathlete/shared';

/** A record is news for a week */
const RECORD_NUDGE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Records one trains for: a pace or a power, not a heart rate */
const PERFORMANCE_RECORDS: RECORD_TYPE[] = [
  RECORD_TYPE.SPEED,
  RECORD_TYPE.POWER,
];

/**
 * Whether an activity holds one of its athlete's all-time bests. The
 * activity's own records do not tell: nearly every activity has some, its
 * best efforts of the day.
 */
export function holdsAllTimeRecord(
  eventId: number,
  allTime: { type: RECORD_TYPE; eventId: number | null }[],
): boolean {
  return allTime.some(
    (record) =>
      record.eventId === eventId && PERFORMANCE_RECORDS.includes(record.type),
  );
}

/**
 * Whether a recent activity of one's own set an all-time best; undefined
 * while the records load. A race has its own word, so it is never one.
 */
export function useSetRecentRecord({
  event,
  isMyActivity,
}: {
  event: ActivityEvent;
  isMyActivity: boolean;
}) {
  const recent =
    Date.now() - new Date(event.startDate).getTime() <= RECORD_NUDGE_MAX_AGE_MS;
  const candidate =
    isMyActivity && recent && !event.isRace && event.athleteId != null;
  const { data: allTime } = useGetRecordsQuery(
    { sport: event.sport, athleteId: event.athleteId ?? undefined },
    { enabled: candidate },
  );
  if (!candidate) return false;
  return allTime ? holdsAllTimeRecord(event.eventId, allTime) : undefined;
}
