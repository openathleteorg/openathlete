import axios from 'axios';

import {
  RoutingServiceClient,
  readRoutingAnswer,
} from './routing-service.client';

describe('readRoutingAnswer', () => {
  it('reads what is left from the headers', () => {
    expect(
      readRoutingAnswer(
        'directions',
        200,
        {
          'x-ratelimit-limit': '2000',
          'x-ratelimit-remaining': '1987',
          'x-ratelimit-reset': '1798372800',
        },
        {},
      ),
    ).toEqual({
      use: 'directions',
      outcome: 'answered',
      limit: 2000,
      remaining: 1987,
      resetsAt: new Date(1798372800 * 1000).toISOString(),
    });
  });

  it('claims nothing the service did not say', () => {
    expect(
      readRoutingAnswer(
        'geocoding',
        200,
        { 'x-ratelimit-remaining': '-1', 'x-ratelimit-reset': 'soon' },
        {},
      ),
    ).toMatchObject({ limit: null, remaining: null, resetsAt: null });
  });

  it.each([
    [401, 'Authorization field missing', 'rejected'],
    [403, 'Access to this API has been disallowed', 'rejected'],
    [403, 'Quota exceeded', 'exhausted'],
    [429, 'Rate limit exceeded', 'busy'],
    [502, 'Bad gateway', 'unavailable'],
  ])('tells %i "%s" apart as %s', (status, error, outcome) => {
    expect(readRoutingAnswer('directions', status, {}, { error }).outcome).toBe(
      outcome,
    );
  });
});

it.each([
  ['its own word', { 'retry-after': '12' }, 12],
  ['the reset of the minute', { 'x-ratelimit-reset': '1030' }, 30],
  ['a reset that is that of the day', { 'x-ratelimit-reset': '9000' }, 60],
  ['nothing', {}, 60],
])('waits after a 429 by %s', (_, headers, seconds) => {
  jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  expect(readRoutingAnswer('directions', 429, headers, {}).retryAfter).toBe(
    seconds,
  );
  jest.restoreAllMocks();
});

describe('RoutingServiceClient', () => {
  afterEach(() => jest.restoreAllMocks());

  it('sends the key in a header, never in the address', async () => {
    const request = jest
      .spyOn(axios, 'request')
      .mockResolvedValue({ status: 200, headers: {}, data: {} });

    await new RoutingServiceClient().check('my-secret-key');

    expect(request).toHaveBeenCalledTimes(3);
    for (const [config] of request.mock.calls) {
      expect(config.headers).toEqual({ Authorization: 'my-secret-key' });
      expect(JSON.stringify([config.url, config.params])).not.toContain(
        'my-secret-key',
      );
    }
  });

  it('reports a failed connection without the error', async () => {
    jest.spyOn(axios, 'request').mockRejectedValue(new Error('my-secret-key'));

    const checks = await new RoutingServiceClient().check('my-secret-key');

    expect(checks.map((check) => check.outcome)).toEqual(
      Array(3).fill('unavailable'),
    );
    expect(JSON.stringify(checks)).not.toContain('my-secret-key');
  });

  it('takes a 404 as no way found when planning, not as a broken key', async () => {
    jest
      .spyOn(axios, 'request')
      .mockResolvedValue({ status: 404, headers: {}, data: {} });
    const client = new RoutingServiceClient();

    const { check } = await client.request('directions', {}, 'key');
    expect(check.outcome).toBe('refused');
    const [probe] = await client.check('key');
    expect(probe.outcome).toBe('unavailable');
  });
});
