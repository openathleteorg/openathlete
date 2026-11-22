import { SPARKS_MAX_PER_MINUTE } from '@openathlete/shared';

import {
  creditCap,
  heldRiding,
  plausibleEffort,
  plausibleRoute,
  rankOf,
  riderName,
} from './world-rules';

const at = (minutes: number) => new Date(Date.UTC(2026, 10, 20, 10, minutes));

describe('World rules', () => {
  it('caps Sparks by the time ridden since the last credit', () => {
    expect(creditCap(at(0), at(10))).toBe(10 * SPARKS_MAX_PER_MINUTE);
    // A burst of calls: nothing more for no time
    expect(creditCap(at(10), at(10))).toBe(0);
    // A long gap counts for the window at most
    expect(creditCap(at(0), new Date(at(0).getTime() + 5 * 3600e3))).toBe(
      30 * SPARKS_MAX_PER_MINUTE,
    );
    // No wallet yet: nothing
    expect(creditCap(null, at(5))).toBe(0);
  });

  it('turns down impossible segment times', () => {
    const sprint = {
      segmentId: 'sprint:seafront-east:f:0',
      distanceM: 350,
      gainM: 0,
      avgPowerW: 900,
    };
    expect(plausibleEffort({ ...sprint, timeMs: 21000 })).toBe(true);
    expect(plausibleEffort({ ...sprint, timeMs: 9000 })).toBe(false);
    const climb = {
      segmentId: 'climb:pic-upper:f:0',
      distanceM: 4000,
      gainM: 300,
      avgPowerW: 300,
    };
    // 300 m in 12 min: a strong amateur
    expect(plausibleEffort({ ...climb, timeMs: 12 * 60000 })).toBe(true);
    // 300 m in 5 min: 3600 m/h, no one
    expect(plausibleEffort({ ...climb, timeMs: 5 * 60000 })).toBe(false);
  });

  it('gives a badge for a route ridden in full only', () => {
    expect(plausibleRoute(10050, 1200, 10000)).toBe(true);
    expect(plausibleRoute(9000, 1200, 10000)).toBe(false);
    expect(plausibleRoute(10000, 100, 10000)).toBe(false);
  });

  it('ranks a time among the bests, ties sharing a rank', () => {
    const times = [30000, 31000, 31000, 35000];
    expect(rankOf(times, 29000)).toBe(1);
    expect(rankOf(times, 31000)).toBe(2);
    expect(rankOf(times, 33000)).toBe(4);
    expect(rankOf([], 33000)).toBe(1);
  });

  it('shows riders by first name and initial', () => {
    expect(riderName(' Tristan ', 'Bouillot')).toBe('Tristan B.');
    expect(riderName('Ana', '')).toBe('Ana');
  });

  it('counts no more riding than the time since the last credit', () => {
    const now = new Date('2026-11-22T10:00:00Z');
    const ago = (minutes: number) => new Date(now.getTime() - minutes * 60000);
    const claim = { ridingS: 600, distanceM: 6000, ascentM: 100 };
    expect(heldRiding(claim, ago(10), now)).toEqual(claim);
    // Five minutes since: five minutes of riding, and what they allow
    expect(heldRiding(claim, ago(5), now)).toEqual({
      ridingS: 300,
      distanceM: 6000,
      ascentM: 100,
    });
    expect(
      heldRiding(
        { ridingS: 600, distanceM: 90_000, ascentM: 2000 },
        ago(10),
        now,
      ),
    ).toEqual({ ridingS: 600, distanceM: 15_000, ascentM: 433 });
    // Never more than the window, nothing before a first credit
    expect(heldRiding({ ...claim, ridingS: 3600 }, ago(600), now).ridingS).toBe(
      1800,
    );
    expect(heldRiding(claim, null, now).ridingS).toBe(0);
  });
});
