// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import {
  metricsPollingInterval,
  personalPollingInterval,
} from './garmin-personal.hooks';

describe('Personal API status polling', () => {
  it('backs off and stops if a queued import never gets a worker', () => {
    expect(personalPollingInterval('queued', 0)).toBe(3000);
    expect(personalPollingInterval('queued', 15000)).toBe(15000);
    expect(personalPollingInterval('queued', 120000)).toBe(false);
    expect(personalPollingInterval('running', 120000)).toBe(3000);
    expect(personalPollingInterval('completed', 0)).toBe(false);
  });
  it('continues bounded polling beyond two minutes until the server queue deadline can recover the job', () => {
    const now = Date.parse('2026-11-02T08:00:00Z');
    expect(
      personalPollingInterval(
        'queued',
        180000,
        new Date(now + 120000).toISOString(),
        now,
      ),
    ).toBe(30000);
    expect(
      personalPollingInterval(
        'queued',
        299000,
        new Date(now + 1000).toISOString(),
        now,
      ),
    ).toBe(1100);
    expect(
      personalPollingInterval(
        'queued',
        301000,
        new Date(now - 1000).toISOString(),
        now,
      ),
    ).toBe(1000);
    expect(personalPollingInterval('failed', 301000, null, now)).toBe(false);
  });
});

describe('Personal API wellness polling', () => {
  it('checks idle background pulls every five minutes while Settings keeps its one-minute interval', () => {
    for (const status of ['idle', 'completed', 'partial', 'failed'] as const) {
      expect(metricsPollingInterval({ status }, true)).toBe(300_000);
      expect(metricsPollingInterval({ status }, false)).toBe(60_000);
    }
  });
  it('retains the three-second cadence during active pulls and derived recalculation', () => {
    for (const background of [true, false]) {
      expect(metricsPollingInterval({ status: 'queued' }, background)).toBe(
        3000,
      );
      expect(metricsPollingInterval({ status: 'running' }, background)).toBe(
        3000,
      );
      expect(
        metricsPollingInterval(
          { status: 'completed', recalculating: true },
          background,
        ),
      ).toBe(3000);
    }
  });
});
