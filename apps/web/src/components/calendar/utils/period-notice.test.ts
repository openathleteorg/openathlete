import { toast } from 'sonner';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CYCLE_KIND,
  Cycle,
  EVENT_TYPE,
  Event,
  SPORT_TYPE,
} from '@openathlete/shared';

import { noticePeriods } from './period-notice';

vi.mock('sonner', () => ({ toast: { warning: vi.fn() } }));
vi.mock('@/paraglide/messages', () => ({
  m: new Proxy(
    {},
    {
      get: (_target, key) => (values?: object) =>
        [String(key), ...Object.values(values ?? {})].join(' '),
    },
  ),
}));

const trip = {
  name: 'Lisbon',
  kind: CYCLE_KIND.TRAVEL,
  startDate: new Date(2026, 9, 15),
  endDate: new Date(2026, 9, 17, 23, 59),
  allowedSports: [SPORT_TYPE.RUNNING],
} as Cycle;
const planned = (sport: SPORT_TYPE, type = EVENT_TYPE.TRAINING) =>
  ({ type, sport, startDate: new Date(2026, 9, 16, 12) }) as Event;

describe('noticePeriods', () => {
  beforeEach(() => vi.mocked(toast.warning).mockClear());

  it('names the period, the sport and what stays possible', () => {
    noticePeriods([planned(SPORT_TYPE.CYCLING)], [trip]);
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith(
      'period_sport_not_possible Lisbon cycling',
      { description: 'cycle_possible_sports sport_running' },
    );
  });

  it('counts several sessions in one notice', () => {
    noticePeriods(
      [
        planned(SPORT_TYPE.CYCLING),
        planned(SPORT_TYPE.RUNNING),
        planned(SPORT_TYPE.SWIMMING, EVENT_TYPE.COMPETITION),
      ],
      [trip],
    );
    expect(toast.warning).toHaveBeenCalledExactlyOnceWith(
      'period_sessions_not_possible 2',
    );
  });

  it('stays silent for possible sports and for notes', () => {
    noticePeriods(
      [
        planned(SPORT_TYPE.RUNNING),
        planned(SPORT_TYPE.CYCLING, EVENT_TYPE.NOTE),
      ],
      [trip],
    );
    expect(toast.warning).not.toHaveBeenCalled();
  });
});
