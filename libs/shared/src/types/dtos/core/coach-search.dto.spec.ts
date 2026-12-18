import { describe, expect, it } from 'vitest';

import { SPORT_TYPE } from '../../misc';
import {
  COACH_SEARCH_CITY_MAX,
  COACH_SEARCH_GOAL_MAX,
  coachSearchRequestDtoSchema,
} from './coach-search.dto';

const valid = {
  sport: SPORT_TYPE.RUNNING,
  goal: '  A first marathon in April  ',
  language: 'fr',
  format: 'REMOTE',
  budget: 'UNKNOWN',
};

describe('coachSearchRequestDtoSchema', () => {
  it('trims the free text and reads an empty city as none', () => {
    const parsed = coachSearchRequestDtoSchema.parse({ ...valid, city: '  ' });
    expect(parsed.goal).toBe('A first marathon in April');
    expect(parsed.city).toBeNull();
  });

  it('caps the free text', () => {
    expect(
      coachSearchRequestDtoSchema.safeParse({
        ...valid,
        goal: 'a'.repeat(COACH_SEARCH_GOAL_MAX + 1),
      }).success,
    ).toBe(false);
    expect(
      coachSearchRequestDtoSchema.safeParse({
        ...valid,
        city: 'a'.repeat(COACH_SEARCH_CITY_MAX + 1),
      }).success,
    ).toBe(false);
    expect(
      coachSearchRequestDtoSchema.safeParse({ ...valid, goal: ' ' }).success,
    ).toBe(false);
  });

  it('only takes the listed choices', () => {
    for (const change of [
      { budget: '1000' },
      { language: 'ja' },
      { format: 'HYBRID' },
      { sport: SPORT_TYPE.YOGA },
    ]) {
      expect(
        coachSearchRequestDtoSchema.safeParse({ ...valid, ...change }).success,
      ).toBe(false);
    }
  });
});
