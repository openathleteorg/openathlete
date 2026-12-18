import { buildDailyLoads, buildWeeklyLoads } from './weekly-load';

const utc = (day: number, hour = 0) => new Date(Date.UTC(2026, 9, day, hour)); // October 2026, Monday the 5th

describe('buildWeeklyLoads', () => {
  const today = utc(14, 10); // Wednesday of the week of the 12th

  const build = (
    entries: { date: Date; value: number }[],
    sessions: { startDate: Date; load: number | null; done: boolean }[],
  ) =>
    buildWeeklyLoads({ from: utc(5), to: utc(25), entries, sessions, today });

  it('returns every UTC week of the range, Monday to Sunday', () => {
    const weeks = build([], []);
    expect(weeks.map((week) => week.weekStart)).toEqual([
      utc(5),
      utc(12),
      utc(19),
    ]);
    expect(weeks[0].weekEnd).toEqual(utc(11));
    expect(weeks.map((week) => week.projected)).toEqual([false, true, true]);
  });

  it('splits done, still planned and missed sessions', () => {
    const [past, current, next] = build(
      [
        { date: utc(6), value: 80 }, // done, linked below
        { date: utc(13), value: 50 },
      ],
      [
        { startDate: utc(6, 7), load: 70, done: true },
        { startDate: utc(8, 7), load: 60, done: false }, // missed
        { startDate: utc(13, 7), load: 40, done: true },
        { startDate: utc(12, 7), load: 30, done: false }, // missed this week
        { startDate: utc(14, 18), load: 45, done: false }, // tonight
        { startDate: utc(20, 7), load: 90, done: false },
        { startDate: utc(21, 7), load: null, done: false }, // no duration
      ],
    );

    expect(past).toMatchObject({ actual: 80, planned: 130, estimated: 0 });
    expect(current).toMatchObject({ actual: 50, planned: 115, estimated: 45 });
    expect(next).toMatchObject({ actual: 0, planned: 90, estimated: 90 });
  });

  it('projects fitness from the sessions still planned, not the missed ones', () => {
    const withPlan = build(
      [{ date: utc(6), value: 100 }],
      [
        { startDate: utc(20, 7), load: 100, done: false },
        { startDate: utc(8, 7), load: 500, done: false }, // missed
      ],
    );
    const withoutPlan = build([{ date: utc(6), value: 100 }], []);

    // The missed session changes nothing
    expect(withPlan[0].fitness).toEqual(withoutPlan[0].fitness);
    expect(withPlan[1].fitness).toEqual(withoutPlan[1].fitness);
    // The planned one raises fatigue more than fitness: form drops
    const form = ({ fitness }: (typeof withPlan)[number]) =>
      fitness.ctl - fitness.atl;
    expect(withPlan[2].fitness.ctl).toBeGreaterThan(withoutPlan[2].fitness.ctl);
    expect(form(withPlan[2])).toBeLessThan(form(withoutPlan[2]));
  });

  it('ignores loads outside the range', () => {
    const weeks = build(
      [{ date: utc(30), value: 100 }],
      [{ startDate: utc(1), load: 100, done: false }],
    );
    expect(weeks.every((week) => week.actual === 0 && week.planned === 0)).toBe(
      true,
    );
  });
});

describe('buildDailyLoads', () => {
  const today = utc(14, 10);
  const entries = [
    { date: utc(6), value: 80 },
    { date: utc(13), value: 50 },
  ];
  const sessions = [
    // Missed: not in the projection
    { startDate: utc(12, 7), load: 60, done: false },
    { startDate: utc(16, 7), load: 70, done: false },
    // Done: its activity is already an entry
    { startDate: utc(13, 7), load: 55, done: true },
  ];

  it('gives each day its load and form, projected from today', () => {
    const days = buildDailyLoads({
      warmupFrom: utc(5),
      from: utc(12),
      to: utc(18),
      entries,
      sessions,
      today,
    });
    expect(days.map((day) => day.date)).toEqual(
      [12, 13, 14, 15, 16, 17, 18].map((day) => utc(day)),
    );
    expect(days.map((day) => day.load)).toEqual([0, 50, 0, 0, 70, 0, 0]);
    expect(days.map((day) => day.projected)).toEqual([
      false,
      false,
      true,
      true,
      true,
      true,
      true,
    ]);
  });

  it('ends each week on the form of the weekly summary', () => {
    const [week] = buildWeeklyLoads({
      from: utc(12),
      to: utc(18),
      entries,
      sessions,
      today,
    });
    const days = buildDailyLoads({
      warmupFrom: utc(12),
      from: utc(12),
      to: utc(18),
      entries,
      sessions,
      today,
    });
    expect(days[6].fitness).toEqual(week.fitness);
  });
});

describe('load bucketing in the athlete time zone', () => {
  const utc = (day: number, hour = 0) => new Date(Date.UTC(2026, 9, day, hour));
  // October 2026: Montreal runs UTC-4 and Kolkata UTC+5:30, so their days
  // drift away from the UTC one in opposite directions
  const MONTREAL = 'America/Montreal';
  const KOLKATA = 'Asia/Kolkata';

  it('counts a session of the local evening as still to do, not missed', () => {
    // 23:00 UTC on the 14th is 19:00 in Montreal on the 13th
    const today = utc(14, 3);
    const sessions = [{ startDate: utc(13, 23), load: 60, done: false }];

    const weeks = buildWeeklyLoads({
      from: utc(5),
      to: utc(25),
      entries: [],
      sessions,
      today,
      timeZone: MONTREAL,
    });
    // The 13th is today in Montreal: the week of the 12th still expects it
    expect(weeks[1].planned).toBe(60);
    expect(weeks[1].estimated).toBe(60);

    // Under the UTC convention the same session is already missed
    const utcWeeks = buildWeeklyLoads({
      from: utc(5),
      to: utc(25),
      entries: [],
      sessions,
      today,
    });
    expect(utcWeeks[1].planned).toBe(60);
    expect(utcWeeks[1].estimated).toBe(0);
  });

  it('buckets a Sunday night session into the week the rider lived', () => {
    // 03:00 UTC on the 12th is 23:00 in Montreal on the 11th, Sunday
    const sessions = [{ startDate: utc(12, 3), load: 80, done: false }];

    const weeks = buildWeeklyLoads({
      from: utc(5),
      to: utc(25),
      entries: [],
      sessions,
      today: utc(14, 10),
      timeZone: MONTREAL,
    });

    expect(weeks[0].planned).toBe(80); // the week of the 5th
    expect(weeks[1].planned).toBe(0); // not the week of the 12th
  });

  it('calls a session of the previous local day missed, east of UTC', () => {
    // 20:00 UTC on the 13th is 01:30 in Kolkata on the 14th; the session at
    // 18:00 UTC happened at 23:30 there, on the previous day
    const today = utc(13, 20);
    const sessions = [{ startDate: utc(13, 18), load: 70, done: false }];

    const weeks = buildWeeklyLoads({
      from: utc(5),
      to: utc(25),
      entries: [],
      sessions,
      today,
      timeZone: KOLKATA,
    });
    expect(weeks[1].estimated).toBe(0); // missed in Kolkata

    const utcWeeks = buildWeeklyLoads({
      from: utc(5),
      to: utc(25),
      entries: [],
      sessions,
      today,
    });
    expect(utcWeeks[1].estimated).toBe(70); // still "today" under UTC
  });

  it('projects the daily load onto the local day', () => {
    // 23:00 UTC on the 13th is 19:00 in Montreal on the 13th, and today is
    // the 14th in UTC but the 13th in Montreal
    const days = buildDailyLoads({
      warmupFrom: utc(12),
      from: utc(12),
      to: utc(18),
      entries: [],
      sessions: [{ startDate: utc(13, 23), load: 60, done: false }],
      today: utc(14, 3),
      timeZone: MONTREAL,
    });

    expect(days[1].date).toEqual(utc(13));
    expect(days[1].load).toBe(60);
    expect(days[1].projected).toBe(true);
  });
});
