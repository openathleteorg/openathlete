import { describe, expect, it } from 'vitest';

import { gpxSport } from './gpx-sport';

describe('gpxSport', () => {
  it('recognizes common track types and Strava numbers', () => {
    expect(gpxSport('running')).toBe('RUNNING');
    expect(gpxSport('Trail Running')).toBe('TRAIL_RUNNING');
    expect(gpxSport('mountain-biking')).toBe('MOUNTAIN_BIKE_RIDE');
    expect(gpxSport('gravel_ride')).toBe('GRAVEL_RIDE');
    expect(gpxSport('9')).toBe('RUNNING');
    expect(gpxSport(1)).toBe('CYCLING');
    expect(gpxSport('parkour')).toBeUndefined();
    expect(gpxSport(undefined)).toBeUndefined();
  });
});
