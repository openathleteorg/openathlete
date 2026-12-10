import type { Request, Response } from 'express';
import { PassThrough } from 'node:stream';

import {
  drainGarminActivityDetails,
  exceedsArrayLimit,
  rejectOversizedArrays,
} from './payload-limits';

describe('exceedsArrayLimit', () => {
  it('accepts arrays up to the limit', () => {
    expect(exceedsArrayLimit({ steps: [1, 2, 3] }, 3)).toBe(false);
  });

  it('finds an oversized array at any depth', () => {
    expect(exceedsArrayLimit({ a: { b: [{ c: [1, 2, 3, 4] }] } }, 3)).toBe(
      true,
    );
  });

  it('counts the items of every array together', () => {
    // Split into small arrays, the same values cost Zod as much to reject
    const sessions = [{ steps: [1, 2] }, { steps: [3] }];
    expect(exceedsArrayLimit({ sessions }, 5)).toBe(false);
    expect(exceedsArrayLimit({ sessions, more: [4, 5] }, 5)).toBe(true);
  });

  it('walks a deeply nested body without overflowing the stack', () => {
    let body: unknown = [];
    for (let i = 0; i < 200_000; i++) body = [body];
    expect(exceedsArrayLimit(body, 200_000)).toBe(false);
  });

  it('ignores bodies that are not objects', () => {
    expect(exceedsArrayLimit(undefined)).toBe(false);
    expect(exceedsArrayLimit('text')).toBe(false);
  });
});

describe('rejectOversizedArrays', () => {
  function run(path: string, body: unknown) {
    const next = jest.fn();
    const json = jest.fn();
    const res = { status: jest.fn().mockReturnValue({ json }) };
    rejectOversizedArrays(
      { path, body } as Request,
      res as unknown as Response,
      next,
    );
    return { next, status: res.status };
  }

  const huge = { items: new Array(10_001).fill(0) };

  it('answers 413 before the body reaches validation', () => {
    const { next, status } = run('/calendar/events', huge);
    expect(status).toHaveBeenCalledWith(413);
    expect(next).not.toHaveBeenCalled();
  });

  it('lets Garmin notifications through, which skip Zod', () => {
    expect(
      run('/provider/garmin/webhook/s3cret/health-ping', huge).next,
    ).toHaveBeenCalled();
  });
});

describe('drainGarminActivityDetails', () => {
  function run(path: string, length: number) {
    const req = Object.assign(new PassThrough(), {
      method: 'POST',
      path,
      headers: { 'content-length': String(length) },
    });
    const json = jest.fn();
    const res = { status: jest.fn().mockReturnValue({ json }) };
    const next = jest.fn();
    drainGarminActivityDetails(
      req as unknown as Request,
      res as unknown as Response,
      next,
    );
    return { req, res, json, next };
  }

  it('reads oversized activity details to the end and answers 200', async () => {
    const { req, res, next } = run(
      '/provider/garmin/webhook/s3cret/activity-details',
      50 * 1024 * 1024,
    );
    req.end(Buffer.alloc(1024));
    await new Promise((resolve) => setImmediate(resolve));
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('refuses activity details past 100 MB', () => {
    const { res, next } = run(
      '/provider/garmin/webhook/s3cret/activity-details',
      101 * 1024 * 1024,
    );
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(413);
  });

  it('leaves smaller bodies and other routes to the JSON parser', () => {
    expect(
      run('/provider/garmin/webhook/s3cret/activity-details', 1024).next,
    ).toHaveBeenCalled();
    expect(
      run('/provider/garmin/webhook', 50 * 1024 * 1024).next,
    ).toHaveBeenCalled();
  });
});
