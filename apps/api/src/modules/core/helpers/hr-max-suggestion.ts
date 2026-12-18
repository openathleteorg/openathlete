import { Prisma, PrismaClient } from '@openathlete/database';

/** Fewer sessions say too little about a maximum */
export const MIN_SESSIONS = 5;
/** Two sessions this close confirm each other, in bpm */
const CONFIRMED_WITHIN = 3;
/** A strap that slips reads above; an athlete who only jogs reads below */
const PLAUSIBLE = { min: 150, max: 220 };

/**
 * The max heart rate a history shows: the highest rate held for a minute
 * that another session confirms. A lone peak is a sensor fault more often
 * than an effort, and a minute held leaves out the spikes of a strap.
 * Null when the sessions say too little: it is a proposal, never a guess.
 * @param peaks the highest minute of each session, in bpm
 */
export function suggestHrMax(peaks: number[]): number | null {
  if (peaks.length < MIN_SESSIONS) return null;
  const sorted = [...peaks].sort((a, b) => b - a);
  for (let i = 0; i < sorted.length - 1; i++) {
    if (sorted[i] > PLAUSIBLE.max) continue;
    if (sorted[i] - sorted[i + 1] <= CONFIRMED_WITHIN) {
      const value = Math.round(sorted[i]);
      return value >= PLAUSIBLE.min ? value : null;
    }
  }
  return null;
}

/**
 * The proposal for an athlete, from the sessions of the last two years:
 * a maximum falls with age. Efforts set aside from the records are left out.
 */
export async function hrMaxSuggestion(
  prisma: Pick<PrismaClient, '$queryRaw'>,
  athleteId: number,
  now = new Date(),
): Promise<{ hrMax: number | null; sessions: number }> {
  const since = new Date(now);
  since.setUTCFullYear(since.getUTCFullYear() - 2);
  const rows = await prisma.$queryRaw<{ peak: number }[]>(Prisma.sql`
    SELECT max(r.value)::float AS peak
    FROM record r
    WHERE r.athlete_id = ${athleteId}
      AND r.type = 'HEARTRATE'
      AND r.duration = 60
      AND r.event_activity_id IS NOT NULL
      AND r.date >= ${since}
      AND NOT EXISTS (
        SELECT 1 FROM record_exclusion x
        WHERE x.event_activity_id = r.event_activity_id
          AND (x.type IS NULL OR x.type = 'HEARTRATE')
          AND (x.duration IS NULL OR x.duration = 60)
      )
    GROUP BY r.event_activity_id
  `);
  const peaks = rows.map((row) => row.peak);
  return { hrMax: suggestHrMax(peaks), sessions: peaks.length };
}
