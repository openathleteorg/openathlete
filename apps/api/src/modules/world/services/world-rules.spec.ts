import { SPARKS_MAX_PER_MINUTE } from '@openathlete/shared';

import {
  creditCap,
  heldRiding,
  paidRecord,
  plausibleEffort,
  plausibleRoute,
  rankOf,
  replayedEffort,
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

  it('turns down impossible segment times, and segments of its own making', () => {
    // 300 m: 21 s is a sprinter, 9 s is 120 km/h
    const sprint = 'sprint:seafront-east:f:0';
    expect(plausibleEffort(sprint, 21000)).toBe(true);
    expect(plausibleEffort(sprint, 9000)).toBe(false);
    // 1200 m and 73 m up: 4 min is strong, 90 s climbs at 2900 m/h
    const climb = 'climb:north-coast-west:f:0';
    expect(plausibleEffort(climb, 4 * 60000)).toBe(true);
    expect(plausibleEffort(climb, 90000)).toBe(false);
    // Not on the island: no leaderboard, no Sparks
    expect(plausibleEffort('sprint:made-up:f:0', 30000)).toBe(false);
  });

  it('turns down a segment ridden again sooner than it takes', () => {
    const at = (s: number) => new Date(1_800_000_000_000 + s * 1000);
    expect(replayedEffort(30000, null, at(0))).toBe(false);
    expect(replayedEffort(30000, at(0), at(10))).toBe(true);
    expect(replayedEffort(30000, at(0), at(400))).toBe(false);
  });

  it('gives a badge for a route of the island ridden in full only', () => {
    // The harbour loop: 5301 m
    expect(plausibleRoute('harbour', 5310, 600)).toBe(true);
    expect(plausibleRoute('harbour', 4000, 600)).toBe(false);
    expect(plausibleRoute('harbour', 5310, 100)).toBe(false);
    expect(plausibleRoute('made-up', 5310, 600)).toBe(false);
  });

  it('holds a day of riding to its cap', () => {
    const at = (min: number) => new Date(1_800_000_000_000 + min * 60000);
    // Ten minutes are worth 150 at most; 3950 already earned leaves 50
    expect(creditCap(at(0), at(10), 3950)).toBe(50);
    expect(creditCap(at(0), at(10), 4000)).toBe(0);
    expect(creditCap(at(0), at(10), 9000)).toBe(0);
  });

  it('pays a record again only when really beaten', () => {
    expect(paidRecord(30000, null)).toBe(true);
    // A hundredth of a second off a best is a record, not a payday
    expect(paidRecord(29990, 30000)).toBe(false);
    expect(paidRecord(29700, 30000)).toBe(true);
  });

  it('counts no riding where no Spark was earned', () => {
    const at = (min: number) => new Date(1_800_000_000_000 + min * 60000);
    const claim = { ridingS: 600, distanceM: 0, ascentM: 0 };
    // Ten minutes on a standing bike: nothing earned, nothing ridden
    expect(heldRiding(claim, at(0), at(10), 0).ridingS).toBe(0);
    // 30 Sparks stand for ten minutes at the slowest pace that counts
    expect(heldRiding(claim, at(0), at(10), 30).ridingS).toBe(600);
    expect(heldRiding(claim, at(0), at(10), 15).ridingS).toBe(300);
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
