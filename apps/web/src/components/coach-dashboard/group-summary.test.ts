import { describe, expect, it } from 'vitest';

import { CoachDashboardAthleteRowDto } from '@openathlete/shared';

import { rowsToWatch, summarizeGroup } from './group-summary';

const row = (
  overrides: Partial<CoachDashboardAthleteRowDto>,
): CoachDashboardAthleteRowDto => ({
  athleteId: 1,
  firstName: 'Ana',
  lastName: 'Test',
  email: null,
  demo: false,
  start: '2026-11-01',
  end: '2026-11-28',
  plannedSessions: 0,
  completedSessions: 0,
  plannedTime: 0,
  completedTime: 0,
  completedDistance: 0,
  lastActivityAt: null,
  compliancePercent: 0,
  form: null,
  alerts: [],
  unreadMessages: 0,
  averageRpe: null,
  metrics: {},
  previous: null,
  questionnaires: { due: 0, answered: 0, lastAnsweredAt: null },
  readiness: { locked: true },
  customMetrics: {},
  ...overrides,
});

describe('summarizeGroup', () => {
  it('weighs compliance by session, not by athlete', () => {
    const summary = summarizeGroup([
      row({ plannedSessions: 1, completedSessions: 0 }),
      row({ plannedSessions: 9, completedSessions: 9 }),
    ]);
    expect(summary.compliancePercent).toBe(90);
    expect(summary.completedSessions).toBe(9);
  });

  it('caps compliance at 100 when athletes did more than planned', () => {
    expect(
      summarizeGroup([row({ plannedSessions: 2, completedSessions: 5 })])
        .compliancePercent,
    ).toBe(100);
  });

  it('says nothing about compliance or form it cannot know', () => {
    const summary = summarizeGroup([row({}), row({})]);
    expect(summary.compliancePercent).toBeNull();
    expect(summary.averageTsb).toBeNull();
    expect(summary.athletes).toBe(2);
  });

  it('averages the form of those who have one, and counts who to watch', () => {
    const summary = summarizeGroup([
      row({ form: { ctl: 50, atl: 60, tsb: -10 } }),
      row({ form: { ctl: 40, atl: 36, tsb: 4 } }),
      row({ alerts: [{ type: 'inactive', days: 9 }] }),
      row({ unreadMessages: 2, completedTime: 3600 }),
    ]);
    expect(summary.averageTsb).toBe(-3);
    expect(summary.toWatch).toBe(2);
    expect(summary.completedTime).toBe(3600);
  });

  it('counts athletes per state, only for a coach with the tool', () => {
    const ready = (level: 'ok' | 'watch' | 'alert' | 'unknown') =>
      row({
        readiness: {
          level,
          signals: [],
          building: [],
          latestDay: null,
          latestSource: null,
          hasDevice: true,
          hasHooper: false,
        },
      });
    expect(summarizeGroup([row({})]).readiness).toBeNull();
    expect(
      summarizeGroup([ready('alert'), ready('ok'), ready('ok'), row({})])
        .readiness,
    ).toEqual({ alert: 1, watch: 0, ok: 2, unknown: 0 });
  });
});

describe('rowsToWatch', () => {
  it('puts pain first, then an unread message, then an idle athlete', () => {
    const queue = rowsToWatch([
      row({ athleteId: 1, alerts: [{ type: 'inactive', days: 12 }] }),
      row({ athleteId: 2 }),
      row({ athleteId: 3, unreadMessages: 2 }),
      row({
        athleteId: 4,
        alerts: [{ type: 'pain', location: 'knee', painScore: 3 }],
      }),
    ]);
    expect(queue.map((item) => item.athleteId)).toEqual([4, 3, 1]);
  });
});
