import { describe, expect, it } from 'vitest';

import {
  MAX_LEVEL,
  STREAK_DAYS_PER_WEEK,
  challengeProgress,
  levelFloor,
  levelOf,
  streakOf,
  weekChallenges,
  weekIndex,
  weekStart,
} from './world-goals';
import { WORLD_CATALOGUE, unlocked } from './world-progress.dto';

const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

describe('levels', () => {
  it('rise ever more slowly with the lifetime Sparks', () => {
    expect(levelFloor(1)).toBe(0);
    expect(levelFloor(2)).toBe(150);
    for (let level = 2; level < MAX_LEVEL; level++)
      expect(levelFloor(level + 1) - levelFloor(level)).toBeGreaterThanOrEqual(
        levelFloor(level) - levelFloor(level - 1),
      );
  });

  it('places a lifetime on its level', () => {
    expect(levelOf(0)).toEqual({ level: 1, floor: 0, next: 150 });
    // The welcome Sparks and a first ride of 45 minutes at endurance
    expect(levelOf(100 + 45 * 7).level).toBe(2);
    expect(levelOf(levelFloor(10)).level).toBe(10);
    expect(levelOf(levelFloor(10) - 1).level).toBe(9);
    expect(levelOf(10_000_000)).toMatchObject({ level: MAX_LEVEL, next: null });
  });

  it('gives each level’s reward from that level only', () => {
    const rewards = WORLD_CATALOGUE.filter((i) => i.price === 0 && i.level);
    expect(rewards.length).toBeGreaterThan(5);
    for (const item of rewards) {
      expect(unlocked(item, item.level! - 1)).toBe(false);
      expect(unlocked(item, item.level!)).toBe(true);
    }
    // One id, one item
    const ids = WORLD_CATALOGUE.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('weeks', () => {
  it('start on Monday 00:00 UTC', () => {
    // Sunday 22 November 2026, late: still the week of Monday the 16th
    expect(weekStart(new Date('2026-11-22T23:59:00Z')).toISOString()).toBe(
      '2026-11-16T00:00:00.000Z',
    );
    expect(weekStart(new Date('2026-11-23T00:00:00Z')).toISOString()).toBe(
      '2026-11-23T00:00:00.000Z',
    );
    expect(weekIndex(day('2026-11-23')) - weekIndex(day('2026-11-22'))).toBe(1);
  });

  it('have three challenges, the same for all, changing week to week', () => {
    const now = day('2026-11-18');
    const week = weekChallenges(now);
    expect(week).toHaveLength(3);
    expect(weekChallenges(day('2026-11-22'))).toEqual(week);
    expect(weekChallenges(day('2026-11-25'))).not.toEqual(week);
    expect(new Set(week.map((c) => c.id)).size).toBe(3);
    // Over a year, every pool's challenges come round
    const seen = new Set<string>();
    for (let w = 0; w < 60; w++)
      for (const c of weekChallenges(new Date(now.getTime() + w * 7 * 864e5)))
        seen.add(`${c.kind}:${c.target}`);
    expect(seen.size).toBe(12);
  });

  it('read each challenge from the week’s tally', () => {
    const tally = {
      distanceM: 42_000,
      ridingS: 5400,
      ascentM: 610,
      climbs: 3,
      sprints: 7,
      days: 2,
    };
    expect(challengeProgress('distance', tally)).toBe(42_000);
    expect(challengeProgress('time', tally)).toBe(5400);
    expect(challengeProgress('ascent', tally)).toBe(610);
    expect(challengeProgress('sprints', tally)).toBe(7);
  });
});

describe('streak', () => {
  const now = day('2026-11-18'); // a Wednesday
  const twice = (monday: string) => {
    const start = day(monday);
    return [start, new Date(start.getTime() + 2 * 864e5)];
  };

  it('counts the weeks in a row with the goal reached', () => {
    expect(STREAK_DAYS_PER_WEEK).toBe(2);
    const days = [
      ...twice('2026-11-02'),
      ...twice('2026-11-09'),
      ...twice('2026-11-16'),
    ];
    expect(streakOf(days, now)).toBe(3);
  });

  it('is not broken by the week under way', () => {
    const days = [...twice('2026-11-02'), ...twice('2026-11-09')];
    expect(streakOf(days, now)).toBe(2);
    // One day only this week: not yet counted, not broken
    expect(streakOf([...days, day('2026-11-16')], now)).toBe(2);
  });

  it('starts again after a week missed', () => {
    const days = [...twice('2026-10-26'), ...twice('2026-11-09')];
    expect(streakOf(days, now)).toBe(1);
    expect(streakOf([day('2026-11-03')], now)).toBe(0);
  });
});
