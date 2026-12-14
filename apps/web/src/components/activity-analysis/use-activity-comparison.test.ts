// @vitest-environment jsdom
import { AxiosError, AxiosHeaders } from 'axios';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { EVENT_TYPE, SPORT_TYPE } from '@openathlete/shared';

import {
  failedToLoad,
  useActivityComparison,
  useComparedStreams,
} from './use-activity-comparison';

const queries = vi.hoisted(() => ({
  useGetEventQuery: vi.fn(),
  useGetEventStreamQuery: vi.fn(),
}));
vi.mock('@/api/event', () => queries);

const httpError = (status: number) =>
  new AxiosError('failed', String(status), undefined, undefined, {
    status,
    statusText: '',
    data: {},
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

describe('failedToLoad', () => {
  it('reads a 404 as an activity without streams', () => {
    expect(failedToLoad(httpError(404))).toBe(false);
    expect(failedToLoad(null)).toBe(false);
  });

  it('reads anything else as streams that could not be loaded', () => {
    expect(failedToLoad(httpError(500))).toBe(true);
    expect(failedToLoad(new AxiosError('offline'))).toBe(true);
  });
});

describe('comparison after a failed refetch', () => {
  it('stops comparing when access to a cached activity is lost', () => {
    queries.useGetEventQuery.mockImplementation((eventId: number) => ({
      data: {
        eventId,
        athleteId: 7,
        type: EVENT_TYPE.ACTIVITY,
        sport: SPORT_TYPE.RUNNING,
      },
      isError: eventId === 2,
      error: eventId === 2 ? httpError(404) : null,
    }));
    function Probe() {
      expect(useActivityComparison(1, 2)).toEqual({
        status: 'problem',
        problem: 'notFound',
      });
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
  });

  it('discards the inaccessible stream while retaining the other side', () => {
    const data = { time: [0, 1], heartrate: [130, 140] };
    queries.useGetEventStreamQuery.mockImplementation((eventId: number) => ({
      data,
      isError: eventId === 1,
      error: eventId === 1 ? httpError(403) : null,
    }));
    function Probe() {
      expect(useComparedStreams(1, 2, true)).toEqual({
        status: 'settled',
        a: undefined,
        b: data,
        failed: { a: true, b: false },
      });
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
  });
});
