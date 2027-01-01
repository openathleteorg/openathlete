import { periodBlocks } from './period-blocks';

const trip = (allowedSports: ('RUNNING' | 'STRENGTH')[]) => ({
  kind: 'TRAVEL' as const,
  allowedSports,
  startDate: new Date('2026-03-02T00:00:00Z'),
  endDate: new Date('2026-03-04T23:59:59.999Z'),
});
const on = (day: string, sport: 'RUNNING' | 'CYCLING' | null) => ({
  sport,
  startDate: new Date(`2026-03-${day}T17:00:00Z`),
});

describe('periodBlocks', () => {
  it('always holds for a full time off, rest days included', () => {
    expect(periodBlocks(trip([]), [])).toBe(true);
  });

  it('lets the possible sports through', () => {
    expect(periodBlocks(trip(['RUNNING']), [on('03', 'RUNNING')])).toBe(false);
  });

  it('holds for another sport landing in the period, its last day included', () => {
    expect(
      periodBlocks(trip(['RUNNING']), [
        on('02', 'RUNNING'),
        on('04', 'CYCLING'),
      ]),
    ).toBe(true);
  });

  it('ignores other sports outside the period, and what has no sport', () => {
    expect(
      periodBlocks(trip(['RUNNING']), [on('05', 'CYCLING'), on('03', null)]),
    ).toBe(false);
  });
});
