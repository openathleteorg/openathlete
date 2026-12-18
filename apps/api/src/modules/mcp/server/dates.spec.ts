import { localDate } from './dates';

describe('localDate', () => {
  it('accepts a calendar date', () => {
    expect(localDate().safeParse('2026-02-28').success).toBe(true);
  });

  it.each(['2026-13-01', '2026-02-30', '2026-00-10'])(
    'refuses %s without throwing',
    (value) => {
      expect(localDate().safeParse(value).success).toBe(false);
    },
  );
});
