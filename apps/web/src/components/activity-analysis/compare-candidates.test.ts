import { describe, expect, it } from 'vitest';

import { EVENT_TYPE, SPORT_TYPE, SeasonEvent } from '@openathlete/shared';

import { compareCandidates, comparePeriodStart } from './compare-candidates';

function season(
  eventId: number,
  startDate: string,
  overrides: Partial<SeasonEvent> = {},
): SeasonEvent {
  return {
    eventId,
    type: EVENT_TYPE.ACTIVITY,
    name: 'Easy run',
    startDate: new Date(startDate),
    sport: SPORT_TYPE.RUNNING,
    plannedSeconds: null,
    plannedMeters: null,
    doneSeconds: 3000,
    doneMeters: 10_000,
    done: false,
    priority: null,
    ...overrides,
  };
}

const source = { eventId: 1, sport: SPORT_TYPE.RUNNING };
const from = new Date('2026-01-01T00:00:00');
const ids = (events: SeasonEvent[]) => events.map((event) => event.eventId);

describe('compareCandidates', () => {
  it("offers the athlete's other activities of the sport, newest first", () => {
    const events = [
      season(1, '2026-06-10T07:00:00Z'),
      season(2, '2026-03-01T07:00:00Z'),
      season(3, '2026-06-01T07:00:00Z'),
      season(4, '2026-05-01T07:00:00Z', { sport: SPORT_TYPE.CYCLING }),
      season(5, '2026-05-02T07:00:00Z', { type: EVENT_TYPE.TRAINING }),
      season(6, '2026-05-03T07:00:00Z', { type: EVENT_TYPE.COMPETITION }),
    ];
    expect(
      ids(compareCandidates(events, source, { search: '', from })),
    ).toEqual([3, 2]);
  });

  it('keeps the period from its first local day', () => {
    const events = [
      season(2, '2025-12-31T12:00:00'),
      season(3, '2026-01-01T00:30:00'),
    ];
    expect(
      ids(compareCandidates(events, source, { search: '', from })),
    ).toEqual([3]);
  });

  it('finds names by every word, whatever the case and accents', () => {
    const events = [
      season(2, '2026-03-01T07:00:00Z', { name: 'Séance piste 10x400' }),
      season(3, '2026-03-02T07:00:00Z', { name: 'Footing' }),
      season(4, '2026-03-03T07:00:00Z', { name: 'Piste VMA' }),
    ];
    const search = (text: string) =>
      ids(compareCandidates(events, source, { search: text, from }));
    expect(search('PISTE')).toEqual([4, 2]);
    expect(search('seance  piste')).toEqual([2]);
    expect(search('400 piste')).toEqual([2]);
    expect(search('tempo')).toEqual([]);
  });
});

describe('comparePeriodStart', () => {
  it('starts at local midnight, that many days back', () => {
    const today = new Date(2026, 11, 11, 18, 45);
    expect(comparePeriodStart('3m', today)).toEqual(new Date(2026, 8, 11));
    expect(comparePeriodStart('1y', today)).toEqual(new Date(2025, 11, 11));
    expect(comparePeriodStart('2y', today)).toEqual(new Date(2024, 11, 12));
  });

  it('stays within the two years the season endpoint serves', () => {
    // 2024 is a leap year: two calendar years back would be 731 days, and a
    // clock change can add an hour
    const today = new Date(2026, 1, 28, 23, 59);
    const days =
      (today.getTime() - comparePeriodStart('2y', today).getTime()) /
      86_400_000;
    expect(days + 1 / 24).toBeLessThan(731);
  });
});
