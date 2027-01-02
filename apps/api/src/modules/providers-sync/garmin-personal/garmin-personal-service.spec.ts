import { syncWindows } from './garmin-personal-service';

jest.mock('@garmin/fitsdk', () => ({}));

const DAY = 86400000;

describe('Personal import windows', () => {
  it('keeps ranges of up to 28 calendar days in a single window', () => {
    expect(syncWindows('2020-02-29', '2020-02-29')).toEqual([
      { startDate: '2020-02-29', endDate: '2020-02-29' },
    ]);
    expect(syncWindows('2020-01-01', '2020-01-28')).toEqual([
      { startDate: '2020-01-01', endDate: '2020-01-28' },
    ]);
  });
  it('splits longer ranges into consecutive windows, oldest first', () => {
    expect(syncWindows('2020-01-01', '2020-03-10')).toEqual([
      { startDate: '2020-01-01', endDate: '2020-01-28' },
      { startDate: '2020-01-29', endDate: '2020-02-25' },
      { startDate: '2020-02-26', endDate: '2020-03-10' },
    ]);
  });
  it('anchors manual windows at the end date, including leap day', () => {
    expect(syncWindows('2020-01-01', '2020-03-10', 'newest-first')).toEqual([
      { startDate: '2020-02-12', endDate: '2020-03-10' },
      { startDate: '2020-01-15', endDate: '2020-02-11' },
      { startDate: '2020-01-01', endDate: '2020-01-14' },
    ]);
  });
  it.each(['oldest-first', 'newest-first'] as const)(
    'covers a leap year exactly and stays gap-free for any range (%s)',
    (order) => {
      const chronological = (start: string, end: string) => {
        const windows = syncWindows(start, end, order);
        return order === 'newest-first' ? windows.reverse() : windows;
      };
      const year = chronological('2020-01-01', '2020-12-31');
      expect(year).toHaveLength(14);
      expect(year[0].startDate).toBe('2020-01-01');
      expect(year[year.length - 1].endDate).toBe('2020-12-31');
      const multiYear = chronological('2019-03-15', '2026-11-02');
      for (const windows of [year, multiYear]) {
        windows.forEach((window, index) => {
          const start = Date.parse(`${window.startDate}T00:00:00Z`);
          const end = Date.parse(`${window.endDate}T00:00:00Z`);
          expect((end - start) / DAY).toBeLessThanOrEqual(27);
          if (index > 0)
            expect(
              start - Date.parse(`${windows[index - 1].endDate}T00:00:00Z`),
            ).toBe(DAY);
        });
      }
    },
  );
  it('returns no windows for an inverted range', () => {
    expect(syncWindows('2020-03-01', '2020-01-01')).toEqual([]);
  });
});
