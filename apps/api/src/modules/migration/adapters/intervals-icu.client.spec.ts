import {
  IntervalsIcuAuthError,
  fetchIntervalsIcu,
} from './intervals-icu.client';

function fakeFetch(status: number, body: unknown = []) {
  const calls: { url: string; auth: string }[] = [];
  const fetcher = (async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      auth: (init?.headers as Record<string, string>).Authorization,
    });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

describe('fetchIntervalsIcu', () => {
  it('reads the athlete, library, a year of plan back and wellness', async () => {
    const { fetcher, calls } = fakeFetch(200, []);
    await fetchIntervalsIcu('secret-key', null, '2026-12-01', fetcher);

    expect(calls.map((c) => c.url)).toEqual([
      'https://intervals.icu/api/v1/athlete/0',
      'https://intervals.icu/api/v1/athlete/0/folders',
      'https://intervals.icu/api/v1/athlete/0/events?oldest=2025-12-01&newest=2028-11-30',
      'https://intervals.icu/api/v1/athlete/0/wellness?oldest=2024-12-01&newest=2026-12-01',
    ]);
    expect(calls[0].auth).toBe(
      `Basic ${Buffer.from('API_KEY:secret-key').toString('base64')}`,
    );
  });

  it("reads a coach's athlete by their id", async () => {
    const { fetcher, calls } = fakeFetch(200, []);
    await fetchIntervalsIcu('k', 'i12345', '2026-12-01', fetcher);
    expect(calls[0].url).toBe('https://intervals.icu/api/v1/athlete/i12345');
  });

  it('tells a refused key from a failure of theirs', async () => {
    await expect(
      fetchIntervalsIcu('bad', null, '2026-12-01', fakeFetch(401).fetcher),
    ).rejects.toBeInstanceOf(IntervalsIcuAuthError);
    await expect(
      fetchIntervalsIcu('k', null, '2026-12-01', fakeFetch(503).fetcher),
    ).rejects.toThrow('intervals.icu answered 503');
  });
});
