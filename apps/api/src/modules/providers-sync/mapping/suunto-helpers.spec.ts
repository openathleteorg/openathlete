import { SportType } from '@openathlete/database';

import { mapSportToSuuntoActivityIds } from './suunto-helpers';

describe('mapSportToSuuntoActivityIds', () => {
  it.each<[SportType, number]>([
    [SportType.RUNNING, 1],
    [SportType.TRAIL_RUNNING, 22],
    [SportType.VIRTUAL_RUN, 53],
    [SportType.CYCLING, 2],
    [SportType.VIRTUAL_RIDE, 52],
    [SportType.MOUNTAIN_BIKE_RIDE, 10],
    [SportType.GRAVEL_RIDE, 99],
    [SportType.SWIMMING, 21],
    [SportType.HIKING, 11],
  ])('offers a %s guide in only its planned sport mode', (sport, id) => {
    expect(mapSportToSuuntoActivityIds(sport)).toEqual([id]);
  });

  it('falls back to a supported mode when the planned mode is unavailable', () => {
    expect(mapSportToSuuntoActivityIds(SportType.E_BIKE_RIDE)).toEqual([2]);
    expect(mapSportToSuuntoActivityIds(SportType.E_MOUNTAIN_BIKE_RIDE)).toEqual(
      [10],
    );
  });

  it('leaves generic guides unrestricted', () => {
    expect(mapSportToSuuntoActivityIds(SportType.TRIATHLON)).toEqual([]);
  });
});
