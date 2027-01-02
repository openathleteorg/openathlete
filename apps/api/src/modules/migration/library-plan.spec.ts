import { SPORT_TYPE } from '@openathlete/shared';

import type { BundleSession } from './bundle';
import { libraryPlanId, libraryPlanOf, mainSportOf } from './library-plan';

const session = (date: string, sport = SPORT_TYPE.RUNNING): BundleSession => ({
  externalId: `s:${date}`,
  date,
  name: `Run ${date}`,
  sport,
  steps: [],
  plannedDuration: 3600,
});

describe('libraryPlanOf', () => {
  it('lays dated sessions out by week from their first Monday', () => {
    // Tuesday 5 January 2027, Sunday 10, Wednesday 20
    const sessions = [
      session('2027-01-20'),
      session('2027-01-05'),
      session('2027-01-10', SPORT_TYPE.STRENGTH),
    ];
    const plan = libraryPlanOf(sessions, 'Piano 100k');
    expect(plan.cycles).toHaveLength(1);
    expect(plan.cycles[0].name).toBe('Piano 100k');
    expect(
      plan.cycles[0].weeks.map((week) =>
        week.sessions.map((s) => [s.dayOfWeek, s.goalDuration]),
      ),
    ).toEqual([
      [
        [2, 3600],
        [0, 3600],
      ],
      [],
      [[3, 3600]],
    ]);
    expect(mainSportOf(sessions)).toBe(SPORT_TYPE.RUNNING);
    expect(libraryPlanId(sessions)).toBe(
      libraryPlanId([...sessions].reverse()),
    );
  });

  it('refuses a plan longer than the library keeps', () => {
    expect(() =>
      libraryPlanOf([session('2027-01-05'), session('2028-03-01')], 'Long'),
    ).toThrow();
  });
});
