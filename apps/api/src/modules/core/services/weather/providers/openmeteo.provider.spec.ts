import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { OpenMeteoWeatherProvider } from './openmeteo.provider';

class InstantRetryProvider extends OpenMeteoWeatherProvider {
  protected retryDelayMs = 0;
  protected timeoutMs = 50;
}

const configWith = (env: Partial<ApiEnvSchemaType> = {}) =>
  ({
    get: (key: keyof ApiEnvSchemaType) => env[key],
  }) as unknown as ConfigService<ApiEnvSchemaType, true>;

const provider = (env?: Partial<ApiEnvSchemaType>) =>
  new InstantRetryProvider(configWith(env));

const answer = (
  status: number,
  cancel = jest.fn().mockResolvedValue(undefined),
  body: unknown = {
    hourly: {
      time: ['2020-01-01T10:00', '2020-01-01T11:00'],
      temperature_2m: [10, 12],
    },
  },
) =>
  ({
    ok: status === 200,
    status,
    body: { cancel } as unknown as ReadableStream,
    json: async () => body,
  }) as Response;

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});

const startDate = new Date('2020-01-01T10:00:00Z');

it('asks once per grid cell and day, however many points fall in it', async () => {
  fetchMock.mockResolvedValue(answer(200));
  // A 3 km loop sampled every 500 m, then a point 20 km away
  const loop = [0, 1, 2, 3, 4, 5, 6].map((k) => ({
    lat: 45.0 + (k % 4) * 0.002,
    lon: 6.0 + (k % 4) * 0.002,
    distM: k * 500,
    timeSec: k * 300,
  }));
  const far = { lat: 45.2, lon: 6.0, distM: 20000, timeSec: 2400 };

  const samples = await provider().fetchSamples({
    startDate,
    points: [...loop, far],
  });

  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(samples).toHaveLength(8);
  // Each sample keeps its own position and is interpolated at its own time
  expect(samples[1].lat).toBe(45.002);
  expect(samples[1].temperatureC).toBeCloseTo(10 + 2 * (300 / 3600));
  expect(samples[7]).toMatchObject({ lat: 45.2, lon: 6.0 });
});

it('tries again once when Open-Meteo is unavailable', async () => {
  const cancel = jest.fn().mockResolvedValue(undefined);
  fetchMock
    .mockResolvedValueOnce(answer(503, cancel))
    .mockResolvedValueOnce(answer(200));
  const samples = await provider().fetchSamples({
    startDate,
    points: [{ lat: 45, lon: 6, distM: 0, timeSec: 0 }],
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(cancel).toHaveBeenCalled();
  expect(samples[0].temperatureC).toBe(10);
});

it('gives up on a request Open-Meteo refuses', async () => {
  const cancel = jest.fn().mockRejectedValue(new Error('already read'));
  fetchMock.mockResolvedValue(answer(400, cancel));
  await expect(
    provider().fetchSamples({
      startDate,
      points: [{ lat: 45, lon: 6, distM: 0, timeSec: 0 }],
    }),
  ).rejects.toThrow('HTTP 400');
  expect(cancel).toHaveBeenCalled();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

const onePoint = {
  startDate,
  points: [{ lat: 45, lon: 6, distM: 0, timeSec: 0 }],
};

it('gives up without retrying when Open-Meteo does not answer in time', async () => {
  fetchMock.mockImplementation(
    (_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) =>
        init.signal?.addEventListener('abort', () =>
          reject(init.signal?.reason),
        ),
      ),
  );
  await expect(provider().fetchSamples(onePoint)).rejects.toThrow(
    'Open-Meteo timed out after 50ms',
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('treats an answer that is not JSON as a failure, without retrying', async () => {
  fetchMock.mockResolvedValue(
    new Response('Unexpected error', { status: 200 }),
  );
  await expect(provider().fetchSamples(onePoint)).rejects.toThrow(
    'Open-Meteo returned a non-JSON body',
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('gives up without retrying when Open-Meteo cannot be reached', async () => {
  const cause = Object.assign(
    new Error('getaddrinfo ENOTFOUND open-meteo.internal'),
    { code: 'ENOTFOUND' },
  );
  fetchMock.mockRejectedValue(
    Object.assign(new TypeError('fetch failed'), { cause }),
  );
  const failure = provider().fetchSamples(onePoint);
  await expect(failure).rejects.toThrow(
    'Open-Meteo request failed: fetch failed (ENOTFOUND)',
  );
  await expect(failure).rejects.toMatchObject({
    cause: expect.objectContaining({ cause }),
  });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('sends forecast and archive requests to OPEN_METEO_BASE_URL when set', async () => {
  fetchMock.mockResolvedValue(answer(200));
  const custom = provider({
    OPEN_METEO_BASE_URL: 'http://weather.local:8080/',
  });
  await custom.fetchSamples({ ...onePoint, startDate: new Date() });
  await custom.fetchSamples(onePoint);
  const urls = fetchMock.mock.calls.map(([url]: [string]) => new URL(url));
  expect(urls.map((u) => u.origin + u.pathname)).toEqual([
    'http://weather.local:8080/v1/forecast',
    'http://weather.local:8080/v1/archive',
  ]);
});

it('sends archive requests to OPEN_METEO_ARCHIVE_BASE_URL when set', async () => {
  fetchMock.mockResolvedValue(answer(200));
  const custom = provider({
    OPEN_METEO_BASE_URL: 'http://forecast.local:8080',
    OPEN_METEO_ARCHIVE_BASE_URL: 'http://archive.local:9090/',
  });
  await custom.fetchSamples({ ...onePoint, startDate: new Date() });
  await custom.fetchSamples(onePoint);
  const urls = fetchMock.mock.calls.map(([url]: [string]) => new URL(url));
  expect(urls.map((u) => u.origin + u.pathname)).toEqual([
    'http://forecast.local:8080/v1/forecast',
    'http://archive.local:9090/v1/archive',
  ]);
});

it('sends archive requests to OPEN_METEO_BASE_URL when the archive override is empty', async () => {
  fetchMock.mockResolvedValue(answer(200));
  await provider({
    OPEN_METEO_BASE_URL: 'http://weather.local:8080',
    OPEN_METEO_ARCHIVE_BASE_URL: '',
  }).fetchSamples(onePoint);
  const [[url]] = fetchMock.mock.calls as [string][];
  expect(url).toMatch(/^http:\/\/weather\.local:8080\/v1\/archive\?/);
});

it('keeps the public forecast host when only the archive is overridden', async () => {
  fetchMock.mockResolvedValue(answer(200));
  const custom = provider({
    OPEN_METEO_ARCHIVE_BASE_URL: 'http://archive.local:9090',
  });
  await custom.fetchSamples({ ...onePoint, startDate: new Date() });
  await custom.fetchSamples(onePoint);
  const urls = fetchMock.mock.calls.map(([url]: [string]) => new URL(url));
  expect(urls.map((u) => u.origin + u.pathname)).toEqual([
    'https://api.open-meteo.com/v1/forecast',
    'http://archive.local:9090/v1/archive',
  ]);
});

it('uses the public Open-Meteo hosts by default', async () => {
  fetchMock.mockResolvedValue(answer(200));
  const standard = provider();
  await standard.fetchSamples({ ...onePoint, startDate: new Date() });
  await standard.fetchSamples(onePoint);
  const urls = fetchMock.mock.calls.map(([url]: [string]) => new URL(url));
  expect(urls.map((u) => u.origin + u.pathname)).toEqual([
    'https://api.open-meteo.com/v1/forecast',
    'https://archive-api.open-meteo.com/v1/archive',
  ]);
});

describe('daily forecast', () => {
  const daily = (over: Record<string, unknown> = {}) =>
    answer(200, undefined, {
      daily: {
        time: ['2026-12-17', '2026-12-18'],
        temperature_2m_max: [7.2, 9.8],
        temperature_2m_min: [-0.4, 3.1],
        weather_code: [3, 61],
        ...over,
      },
    });

  it('asks one place for its days, bucketed at that place', async () => {
    fetchMock.mockResolvedValue(daily());
    const days = await provider().fetchDaily({
      latitude: 51.05,
      longitude: 13.74,
      days: 7,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = new URL((fetchMock.mock.calls[0] as [string])[0]);
    expect(url.pathname).toBe('/v1/forecast');
    expect(url.searchParams.get('latitude')).toBe('51.05');
    expect(url.searchParams.get('longitude')).toBe('13.74');
    expect(url.searchParams.get('forecast_days')).toBe('7');
    // The place's own days, not the server's: timezone=auto
    expect(url.searchParams.get('timezone')).toBe('auto');
    expect(url.searchParams.get('daily')).toBe(
      'temperature_2m_max,temperature_2m_min,weather_code',
    );
    expect(url.searchParams.get('hourly')).toBeNull();
    // The calendar shows the coming week only: no day before today
    expect(url.searchParams.get('past_days')).toBeNull();

    expect(days).toEqual([
      { date: '2026-12-17', tempMaxC: 7.2, tempMinC: -0.4, weatherCode: 3 },
      { date: '2026-12-18', tempMaxC: 9.8, tempMinC: 3.1, weatherCode: 61 },
    ]);
  });

  it('clamps the day count to what the API answers', async () => {
    fetchMock.mockResolvedValue(daily());
    await provider().fetchDaily({
      latitude: 51.05,
      longitude: 13.74,
      // Open-Meteo answers 16 days at most and refuses the whole request
      days: 99,
    });
    const url = new URL((fetchMock.mock.calls[0] as [string])[0]);
    expect(url.searchParams.get('forecast_days')).toBe('16');
  });

  it('reads nulls and missing values as absent, not as zero', async () => {
    fetchMock.mockResolvedValue(
      daily({ temperature_2m_max: [null, 9.8], weather_code: [null, 61] }),
    );
    const days = await provider().fetchDaily({
      latitude: 51.05,
      longitude: 13.74,
      days: 2,
    });
    expect(days[0]).toEqual({
      date: '2026-12-17',
      tempMaxC: undefined,
      tempMinC: -0.4,
      weatherCode: undefined,
    });
  });

  it('reads the older weathercode name Open-Meteo still answers', async () => {
    fetchMock.mockResolvedValue(
      daily({ weather_code: undefined, weathercode: [0, 2] }),
    );
    const days = await provider().fetchDaily({
      latitude: 51.05,
      longitude: 13.74,
      days: 2,
    });
    expect(days.map((d) => d.weatherCode)).toEqual([0, 2]);
  });
});

describe('place search', () => {
  it('turns a typed name into places with their coordinates', async () => {
    fetchMock.mockResolvedValue(
      answer(200, undefined, {
        results: [
          {
            name: 'Dresden',
            latitude: 51.05089,
            longitude: 13.73832,
            admin1: 'Sachsen',
            country: 'Deutschland',
          },
          {
            name: 'Dresden',
            latitude: 36.0,
            longitude: -88.0,
            country: 'United States',
          },
        ],
      }),
    );
    const places = await provider().searchPlaces('  Dresden ');

    const url = new URL((fetchMock.mock.calls[0] as [string])[0]);
    expect(url.origin + url.pathname).toBe(
      'https://geocoding-api.open-meteo.com/v1/search',
    );
    expect(url.searchParams.get('name')).toBe('Dresden');
    expect(places).toEqual([
      {
        label: 'Dresden, Sachsen, Deutschland',
        latitude: 51.05089,
        longitude: 13.73832,
      },
      { label: 'Dresden, United States', latitude: 36, longitude: -88 },
    ]);
  });

  it('asks nothing for a name too short to mean a place', async () => {
    const places = await provider().searchPlaces(' D ');
    expect(places).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("searches on the instance's own geocoder when one is set", async () => {
    fetchMock.mockResolvedValue(answer(200, undefined, { results: [] }));
    await provider({
      OPEN_METEO_BASE_URL: 'http://weather.local:8080',
      OPEN_METEO_GEOCODING_BASE_URL: 'http://geocoding.local:8081',
    }).searchPlaces('Dresden');
    const url = new URL((fetchMock.mock.calls[0] as [string])[0]);
    expect(url.origin + url.pathname).toBe(
      'http://geocoding.local:8081/v1/search',
    );
  });

  it('keeps the public geocoder when only the forecast host is set', async () => {
    fetchMock.mockResolvedValue(answer(200, undefined, { results: [] }));
    await provider({
      OPEN_METEO_BASE_URL: 'http://weather.local:8080',
    }).searchPlaces('Dresden');
    const url = new URL((fetchMock.mock.calls[0] as [string])[0]);
    expect(url.origin + url.pathname).toBe(
      'https://geocoding-api.open-meteo.com/v1/search',
    );
  });

  it('asks for the place names in the language it is given', async () => {
    fetchMock.mockResolvedValue(answer(200, undefined, { results: [] }));
    await provider().searchPlaces('Dresden', 'de');
    await provider().searchPlaces('Dresden', 'pt-BR');
    await provider().searchPlaces('Dresden', 'PT_BR');
    await provider().searchPlaces('Dresden', 'klingon');
    const langs = fetchMock.mock.calls.map((call) =>
      new URL((call as [string])[0]).searchParams.get('language'),
    );
    expect(langs).toEqual(['de', 'pt', 'pt', 'en']);
  });

  it('skips a result without coordinates', async () => {
    fetchMock.mockResolvedValue(
      answer(200, undefined, {
        results: [
          { name: 'Nowhere' },
          { name: 'Dresden', latitude: 51, longitude: 13 },
        ],
      }),
    );
    const places = await provider().searchPlaces('Dresden');
    expect(places).toEqual([{ label: 'Dresden', latitude: 51, longitude: 13 }]);
  });
});
