import { timeOffLines } from './period-context';

describe('timeOffLines', () => {
  const period = {
    kind: 'TRAVEL' as const,
    name: 'Lisbon',
    description: '',
    // Local days in Paris
    startDate: new Date('2026-10-11T22:00:00Z'),
    endDate: new Date('2026-10-14T21:59:59.999Z'),
    allowedSports: [],
  };

  it('says that no training is possible', () => {
    expect(timeOffLines([period], 'Europe/Paris')).toBe(
      '- travel, 2026-10-12 to 2026-10-14: no training possible, "Lisbon"',
    );
  });

  it('names the sports still possible', () => {
    expect(
      timeOffLines(
        [
          {
            ...period,
            allowedSports: ['TRAIL_RUNNING', 'STRENGTH'],
            description: 'Hotel gym',
          },
        ],
        'Europe/Paris',
      ),
    ).toBe(
      '- travel, 2026-10-12 to 2026-10-14: only possible: trail running, strength, "Lisbon" "Hotel gym"',
    );
  });
});
