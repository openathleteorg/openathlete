import { describe, expect, it } from 'vitest';

import { SPORT_TYPE } from '../../misc/core/sport-type.enum';
import {
  isSportExcluded,
  providerPreferencesSchema,
} from './provider-preferences.dto';

describe('isSportExcluded', () => {
  it('leaves out only the excluded sports', () => {
    const excluded = [SPORT_TYPE.WALK, SPORT_TYPE.SOCCER];
    expect(isSportExcluded(excluded, SPORT_TYPE.WALK)).toBe(true);
    expect(isSportExcluded(excluded, SPORT_TYPE.SOCCER)).toBe(true);
    expect(isSportExcluded(excluded, SPORT_TYPE.RUNNING)).toBe(false);
  });

  it('keeps everything without a filter', () => {
    expect(isSportExcluded([], SPORT_TYPE.WALK)).toBe(false);
    expect(isSportExcluded(null, SPORT_TYPE.WALK)).toBe(false);
    expect(isSportExcluded(undefined, SPORT_TYPE.WALK)).toBe(false);
  });

  it('keeps an activity whose sport is unknown', () => {
    expect(isSportExcluded([SPORT_TYPE.WALK], undefined)).toBe(false);
    expect(isSportExcluded([SPORT_TYPE.WALK], '')).toBe(false);
  });

  it('is a deny-list: a sport it does not name still comes in', () => {
    const everyOtherSport = Object.values(SPORT_TYPE).filter(
      (sport) => sport !== SPORT_TYPE.PICKLEBALL,
    );
    expect(isSportExcluded(everyOtherSport, SPORT_TYPE.PICKLEBALL)).toBe(false);
  });
});

describe('providerPreferencesSchema excludedSports', () => {
  it('accepts an empty list, which turns the filter off', () => {
    expect(providerPreferencesSchema.parse({ excludedSports: [] })).toEqual({
      excludedSports: [],
    });
  });

  it('drops duplicates', () => {
    expect(
      providerPreferencesSchema.parse({
        excludedSports: [SPORT_TYPE.WALK, SPORT_TYPE.WALK],
      }).excludedSports,
    ).toEqual([SPORT_TYPE.WALK]);
  });

  it('refuses a sport that does not exist', () => {
    expect(
      providerPreferencesSchema.safeParse({ excludedSports: ['PADEL'] })
        .success,
    ).toBe(false);
  });
});
