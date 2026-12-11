import { ToolError } from './context';
import { VolumeActivity, checkVolumeRange, summarizeVolume } from './volume';

const ride = (
  startDate: string,
  extra: Partial<VolumeActivity> = {},
): VolumeActivity => ({
  startDate: new Date(startDate),
  sport: 'CYCLING',
  movingTime: 3600,
  distance: 30_000,
  elevationGain: 250,
  equipment: null,
  ...extra,
});

describe('MCP training volume', () => {
  it('lists every week of the range by sport, empty ones included', () => {
    const summary = summarizeVolume(
      [
        ride('2026-03-03T07:00:00Z'),
        ride('2026-03-04T07:00:00Z', { sport: 'RUNNING', movingTime: 7200 }),
      ],
      { from: '2026-03-02', to: '2026-03-15', timeZone: 'UTC' },
      'week',
      'sport',
    );
    expect(summary).toEqual({
      weeks: [
        {
          weekStart: '2026-03-02',
          hours: 3,
          activities: 2,
          bySport: [
            {
              sport: 'RUNNING',
              activities: 1,
              hours: 2,
              km: 30,
              elevationGainM: 250,
            },
            {
              sport: 'CYCLING',
              activities: 1,
              hours: 1,
              km: 30,
              elevationGainM: 250,
            },
          ],
        },
        { weekStart: '2026-03-09', hours: 0, activities: 0, bySport: [] },
      ],
    });
  });

  it.each([
    // An evening in Los Angeles is already the next day in UTC
    ['America/Los_Angeles', '2026-02-01T05:00:00Z', '2026-01'],
    // A morning in Auckland is still the day before in UTC
    ['Pacific/Auckland', '2026-01-31T13:00:00Z', '2026-02'],
  ])(
    'buckets months by the local calendar in %s',
    (timeZone, startDate, month) => {
      const summary = summarizeVolume(
        [ride(startDate)],
        { from: '2026-01-01', to: '2026-02-28', timeZone },
        'month',
        'none',
      );
      expect(summary.months).toEqual(
        ['2026-01', '2026-02'].map((key) => ({
          month: key,
          ...(key === month
            ? { hours: 1, activities: 1, km: 30, elevationGainM: 250 }
            : { hours: 0, activities: 0, km: 0, elevationGainM: 0 }),
        })),
      );
    },
  );

  it('totals years without a breakdown', () => {
    const summary = summarizeVolume(
      [
        // Already New Year's Day in Paris
        ride('2024-12-31T23:30:00Z'),
        ride('2026-06-01T07:00:00Z'),
        ride('2026-07-01T07:00:00Z', { distance: 12_345, elevationGain: 10 }),
      ],
      { from: '2024-06-01', to: '2026-12-31', timeZone: 'Europe/Paris' },
      'year',
      'none',
    );
    expect(summary).toEqual({
      years: [
        {
          year: '2024',
          from: '2024-06-01',
          to: '2024-12-31',
          hours: 0,
          activities: 0,
          km: 0,
          elevationGainM: 0,
        },
        { year: '2025', hours: 1, activities: 1, km: 30, elevationGainM: 250 },
        {
          year: '2026',
          hours: 2,
          activities: 2,
          km: 42.3,
          elevationGainM: 260,
        },
      ],
    });
  });

  it('dates the months the range only partly covers', () => {
    const summary = summarizeVolume(
      [ride('2025-06-20T07:00:00Z')],
      { from: '2025-06-15', to: '2025-08-10', timeZone: 'UTC' },
      'month',
      'none',
    );
    expect(
      summary.months?.map(({ month, from, to }) => ({ month, from, to })),
    ).toEqual([
      { month: '2025-06', from: '2025-06-15', to: '2025-06-30' },
      { month: '2025-07', from: undefined, to: undefined },
      { month: '2025-08', from: '2025-08-01', to: '2025-08-10' },
    ]);
    expect(summary.months?.[1]).not.toHaveProperty('from');
  });

  it('groups by gear, activities without any under no equipment', () => {
    const bike = { equipmentId: 7, name: 'Road bike' };
    const summary = summarizeVolume(
      [
        ride('2026-03-03T07:00:00Z', { equipment: bike, movingTime: 7200 }),
        ride('2026-03-04T07:00:00Z', { equipment: bike }),
        ride('2026-03-05T07:00:00Z', { sport: 'RUNNING' }),
      ],
      { from: '2026-03-01', to: '2026-03-31', timeZone: 'UTC' },
      'month',
      'equipment',
    );
    expect(summary.months?.[0].byEquipment).toEqual([
      {
        equipmentId: 7,
        name: 'Road bike',
        activities: 2,
        hours: 3,
        km: 60,
        elevationGainM: 500,
      },
      {
        equipmentId: null,
        name: 'No equipment',
        activities: 1,
        hours: 1,
        km: 30,
        elevationGainM: 250,
      },
    ]);
  });

  it.each([
    ['week', '2025-01-01', '2026-01-02', 'At most 366 days'],
    ['month', '2021-01-01', '2026-01-01', 'By month, at most 5 years'],
    ['year', '2006-01-01', '2026-01-01', 'By year, at most 20 years'],
  ] as const)('caps a range by %s', (period, from, to, message) => {
    expect(() => checkVolumeRange(from, to, 'UTC', period)).toThrow(ToolError);
    expect(() => checkVolumeRange(from, to, 'UTC', period)).toThrow(message);
  });

  it.each([
    ['week', '2025-01-01', '2026-01-01'],
    ['month', '2021-01-01', '2025-12-31'],
    ['year', '2006-01-01', '2025-12-31'],
  ] as const)('accepts the longest range by %s', (period, from, to) => {
    expect(() => checkVolumeRange(from, to, 'UTC', period)).not.toThrow();
  });

  it('refuses an end before the start', () => {
    expect(() =>
      checkVolumeRange('2026-02-01', '2026-01-01', 'UTC', 'year'),
    ).toThrow('The end date is before the start date.');
  });
});
