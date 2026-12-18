import type { IntervalsIcuExport } from './intervals-icu.adapter';

const BASE_URL = 'https://intervals.icu/api/v1';
const TIMEOUT_MS = 60_000;
/** The planned calendar we bring: a year back, and all that is planned ahead */
const EVENTS_BACK_DAYS = 365;
const EVENTS_AHEAD_DAYS = 730;
/** Wellness history: two years */
const WELLNESS_BACK_DAYS = 730;

/** The key was refused: the user has to paste another */
export class IntervalsIcuAuthError extends Error {
  constructor() {
    super('intervals.icu refused the API key');
    this.name = 'IntervalsIcuAuthError';
  }
}

/**
 * Reads an athlete's intervals.icu with their personal API key, which its
 * API terms allow for this (https://forum.intervals.icu/t/114087). A
 * coach's key reads an athlete they coach by their id ("i12345").
 */
export async function fetchIntervalsIcu(
  apiKey: string,
  athleteId: string | null,
  today: string,
  fetcher: typeof fetch = fetch,
): Promise<IntervalsIcuExport> {
  const id = athleteId ?? '0';
  const auth = `Basic ${Buffer.from(`API_KEY:${apiKey}`).toString('base64')}`;
  const get = async <T>(path: string): Promise<T> => {
    const response = await fetcher(`${BASE_URL}/athlete/${id}${path}`, {
      headers: { Authorization: auth, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) {
      throw new IntervalsIcuAuthError();
    }
    if (!response.ok) {
      throw new Error(`intervals.icu answered ${response.status} on ${path}`);
    }
    return (await response.json()) as T;
  };

  const athlete = await get<IntervalsIcuExport['athlete']>('');
  // One request at a time: the API is a one-person project, be gentle
  const folders = await get<IntervalsIcuExport['folders']>('/folders');
  const events = await get<IntervalsIcuExport['events']>(
    `/events?oldest=${shift(today, -EVENTS_BACK_DAYS)}&newest=${shift(today, EVENTS_AHEAD_DAYS)}`,
  );
  const wellness = await get<IntervalsIcuExport['wellness']>(
    `/wellness?oldest=${shift(today, -WELLNESS_BACK_DAYS)}&newest=${today}`,
  );
  return { athlete, folders, events, wellness, today };
}

function shift(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}
