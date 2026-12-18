import { isWorthTelling, recordWeek } from './record-notification.service';

describe('isWorthTelling', () => {
  it.each([
    ['RUN', 1000, null, true],
    ['RUN', 400, null, false],
    ['SWIM', 400, null, true],
    ['SWIM', 100, null, false],
    ['RIDE', null, 60, true],
    ['RIDE', null, 5, false],
  ] as const)('%s over %s m / %s s: %s', (family, distance, duration, told) => {
    expect(isWorthTelling({ family, distance, duration })).toBe(told);
  });
});

describe('recordWeek', () => {
  it('is the Monday of the week, in UTC, Sunday included', () => {
    expect(recordWeek(new Date('2026-12-16T20:00:00Z'))).toBe('2026-12-14');
    expect(recordWeek(new Date('2026-12-14T00:00:00Z'))).toBe('2026-12-14');
    expect(recordWeek(new Date('2026-12-20T23:59:00Z'))).toBe('2026-12-14');
    expect(recordWeek(new Date('2026-12-21T00:00:00Z'))).toBe('2026-12-21');
  });
});
