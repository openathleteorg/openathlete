import { describe, expect, it } from 'vitest';

import { ROUTE_SPORTS } from '../types/dtos/core/training-route.dto';
import { gpxSport } from './gpx-sport';

describe('gpxSport', () => {
  it('recognizes common track types and Strava numbers', () => {
    expect(gpxSport('running')).toBe('RUNNING');
    expect(gpxSport('Trail Running')).toBe('TRAIL_RUNNING');
    expect(gpxSport('mountain-biking')).toBe('MOUNTAIN_BIKE_RIDE');
    expect(gpxSport('gravel_ride')).toBe('GRAVEL_RIDE');
    expect(gpxSport('9')).toBe('RUNNING');
    expect(gpxSport(1)).toBe('CYCLING');
    expect(gpxSport('skate_skiing_ws')).toBe('NORDIC_SKI');
    expect(gpxSport(8)).toBe('ROLLER_SKI');
    expect(gpxSport('parkour')).toBeUndefined();
    expect(gpxSport(undefined)).toBeUndefined();
  });

  it('reads back every sport with routes from our own files', () => {
    for (const sport of ROUTE_SPORTS) {
      expect(gpxSport(sport.toLowerCase())).toBe(sport);
    }
  });
});
