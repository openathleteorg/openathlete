import { concept2Activity, concept2ResultSchema } from './concept2.mapper';

describe('Concept2 result mapping', () => {
  it('uses the athlete timezone when Concept2 has no UTC timestamp', () => {
    const result = concept2ResultSchema.parse({
      id: 12,
      date: '2026-12-24 12:30:45',
      type: 'bike',
      distance: 5000,
      time: 6000,
      rest_time: 300,
    });
    const activity = concept2Activity(result, 'Europe/Berlin');
    expect(activity).toMatchObject({
      sport: 'CYCLING',
      endDate: new Date('2026-12-24T11:30:45Z'),
      startDate: new Date('2026-12-24T11:20:15Z'),
      duration: 600,
    });
  });

  it.each(['2026-12-24', '2026-12-24 00:00:00'])(
    'keeps a result entered without a time on its own day: %s',
    (date) => {
      const result = concept2ResultSchema.parse({
        id: 15,
        date,
        date_utc: date.length > 10 ? '2026-12-23 23:00:00' : null,
        type: 'rower',
        distance: 5000,
        time: 12000,
      });
      expect(concept2Activity(result, 'Europe/Berlin')).toMatchObject({
        startDate: new Date('2026-12-24T11:00:00Z'),
        endDate: new Date('2026-12-24T11:20:00Z'),
      });
    },
  );

  it('uses Concept2 UTC dates in preference to the athlete timezone', () => {
    const result = concept2ResultSchema.parse({
      id: 13,
      date: '2026-12-24 12:30:00',
      date_utc: '2026-12-24 09:30:00',
      type: 'skierg',
      distance: 1000,
      time: 2000,
    });
    expect(concept2Activity(result, 'Europe/Berlin').endDate).toEqual(
      new Date('2026-12-24T09:30:00Z'),
    );
  });

  it('accepts heart rate values returned as strings or numbers', () => {
    const result = concept2ResultSchema.parse({
      id: 14,
      date: '2026-12-24 12:30:00',
      type: 'rower',
      distance: 1000,
      time: 2000,
      heart_rate: { average: '140', max: 160 },
    });
    expect(result.heart_rate).toEqual({ average: 140, max: 160 });
  });
});
