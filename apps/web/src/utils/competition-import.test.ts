import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type CompetitionEvent,
  EVENT_TYPE,
  SPORT_TYPE,
} from '@openathlete/shared';

import {
  COMPETITION_IMPORT_STORAGE_KEY,
  COMPETITION_IMPORT_TTL_MS,
  competitionStart,
  forgetCompetitionImport,
  prefilledCompetition,
  readPendingCompetitionImport,
  rememberCompetitionImport,
  withReceivedFields,
} from './competition-import';

const request = {
  name: 'Lake trail',
  date: '2027-05-02',
  links: [{ label: 'Website', url: 'https://example.com/race' }],
  source: 'example',
  ref: 'race-42',
};

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

describe('a race waiting through sign-in', () => {
  beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('comes back after login or sign-up, within the hour', () => {
    rememberCompetitionImport(request, 1_000);
    expect(readPendingCompetitionImport(1_000 + 59 * 60 * 1000)).toEqual(
      request,
    );
  });

  it('is gone after an hour', () => {
    rememberCompetitionImport(request, 1_000);
    expect(
      readPendingCompetitionImport(1_000 + COMPETITION_IMPORT_TTL_MS),
    ).toBeNull();
    expect(localStorage.getItem(COMPETITION_IMPORT_STORAGE_KEY)).toBeNull();
  });

  it('drops what another script wrote in its place', () => {
    localStorage.setItem(
      COMPETITION_IMPORT_STORAGE_KEY,
      JSON.stringify({
        request: { ...request, links: [{ label: 'x', url: 'javascript:1' }] },
        savedAt: Date.now(),
      }),
    );
    expect(readPendingCompetitionImport()).toBeNull();
    localStorage.setItem(COMPETITION_IMPORT_STORAGE_KEY, '{not json');
    expect(readPendingCompetitionImport()).toBeNull();
  });

  it('is forgotten once handled', () => {
    rememberCompetitionImport(request);
    forgetCompetitionImport();
    expect(readPendingCompetitionImport()).toBeNull();
  });

  it('starts at its time, else at midday, on the athlete’s clock', () => {
    expect(competitionStart({ ...request, time: '07:30' })).toEqual(
      new Date(2027, 4, 2, 7, 30),
    );
    expect(competitionStart(request).getHours()).toBe(12);
  });
});

describe('the form a received race opens', () => {
  it('prefills a new race, origin included, without a priority', () => {
    const prefilled = prefilledCompetition({
      ...request,
      sport: SPORT_TYPE.TRAIL_RUNNING,
      distance: 42195,
      location: 'Annecy',
    });
    expect(prefilled).toMatchObject({
      type: EVENT_TYPE.COMPETITION,
      name: 'Lake trail',
      sport: SPORT_TYPE.TRAIL_RUNNING,
      goalDistance: 42195,
      goalElevationGain: null,
      locationName: 'Annecy',
      links: request.links,
      source: 'example',
      externalId: 'race-42',
    });
    expect(prefilled).not.toHaveProperty('priority');
  });

  it('changes only what was received on a race already added', () => {
    const existing = {
      eventId: 5,
      type: EVENT_TYPE.COMPETITION,
      name: 'Old name',
      sport: SPORT_TYPE.RUNNING,
      priority: 'A',
      goalDistance: 21000,
      startDate: new Date(2027, 4, 1, 9, 0),
      endDate: new Date(2027, 4, 1, 11, 0),
      links: [{ label: 'Mine', url: 'https://example.org' }],
      locationName: 'Paris',
      latitude: 48.8,
      longitude: 2.3,
    } as unknown as CompetitionEvent;

    const merged = withReceivedFields(existing, { ...request, time: '08:00' });

    expect(merged).toMatchObject({
      name: 'Lake trail',
      priority: 'A',
      goalDistance: 21000,
      startDate: new Date(2027, 4, 2, 8, 0),
      // The length the athlete planned stays
      endDate: new Date(2027, 4, 2, 10, 0),
      links: request.links,
      locationName: 'Paris',
      latitude: 48.8,
    });
  });
});
