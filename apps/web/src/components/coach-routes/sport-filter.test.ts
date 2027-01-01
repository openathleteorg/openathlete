import { describe, expect, it } from 'vitest';

import {
  ROUTE_SPORTS,
  type RouteSport,
  SPORT_TYPE,
  isRouteSport,
  routeSportGroup,
} from '@openathlete/shared';

import { filterForSession, groupsOf, routesFor } from './sport-filter';

const route = (name: string, sport: RouteSport | null) => ({ name, sport });
const ROUTES = [
  route('Alp', SPORT_TYPE.CYCLING),
  route('Before', null),
  route('City', SPORT_TYPE.RUNNING),
  route('Dirt', SPORT_TYPE.GRAVEL_RIDE),
];
const names = (...args: Parameters<typeof routesFor>) =>
  routesFor(...args).map((shown) => (shown as (typeof ROUTES)[number]).name);

describe('the sports with routes', () => {
  it('are runs, rides and ski sessions on the ground, each in one group', () => {
    expect(routeSportGroup('E_MOUNTAIN_BIKE_RIDE')).toBe('CYCLING');
    expect(routeSportGroup('TRAIL_RUNNING')).toBe('RUNNING');
    expect(routeSportGroup('ROLLER_SKI')).toBe('SKIING');
    expect(new Set(ROUTE_SPORTS).size).toBe(ROUTE_SPORTS.length);
    for (const sport of [
      'VIRTUAL_RIDE',
      'VIRTUAL_RUN',
      'ALPINE_SKI',
      'SWIMMING',
    ]) {
      expect(isRouteSport(sport)).toBe(false);
      expect(routeSportGroup(sport)).toBeNull();
    }
  });
});

describe('kept routes by sport', () => {
  it('lists all by name without a filter', () => {
    expect(names(ROUTES, {})).toEqual(['Alp', 'Before', 'City', 'Dirt']);
  });

  it('puts the sport of the session first and those without one last', () => {
    const filter = filterForSession(SPORT_TYPE.GRAVEL_RIDE);
    expect(filter).toEqual({ group: 'CYCLING' });
    expect(names(ROUTES, filter, SPORT_TYPE.GRAVEL_RIDE)).toEqual([
      'Dirt',
      'Alp',
      'Before',
    ]);
  });

  it('puts roller skiing before the snow tracks of its group', () => {
    const kept = [
      route('Alp', SPORT_TYPE.CYCLING),
      route('Loipe', SPORT_TYPE.NORDIC_SKI),
      route('Tarmac', SPORT_TYPE.ROLLER_SKI),
    ];
    const filter = filterForSession(SPORT_TYPE.ROLLER_SKI);
    expect(names(kept, filter, SPORT_TYPE.ROLLER_SKI)).toEqual([
      'Tarmac',
      'Loipe',
    ]);
  });

  it('takes one sport by its word', () => {
    expect(names(ROUTES, { sport: SPORT_TYPE.CYCLING })).toEqual(['Alp']);
  });

  it('offers the groups with routes, and the one chosen', () => {
    expect(groupsOf(ROUTES, {})).toEqual(['RUNNING', 'CYCLING']);
    expect(groupsOf([route('Before', null)], {})).toEqual([]);
    expect(groupsOf([ROUTES[0]], { group: 'RUNNING' })).toEqual([
      'RUNNING',
      'CYCLING',
    ]);
  });
});
