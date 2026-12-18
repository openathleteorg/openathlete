import { describe, expect, it } from 'vitest';

import {
  competitionDetailsSchema,
  competitionRequestOrigin,
  parseAddCompetitionParams,
  parseCompetitionLinkParam,
} from './competition-details.dto';

// The lib's types have no DOM: the test runs where URLSearchParams exists
declare const URLSearchParams: new (init: string) => {
  get(name: string): string | null;
  getAll(name: string): string[];
};

const parse = (query: string) =>
  parseAddCompetitionParams(new URLSearchParams(query));

describe('parseAddCompetitionParams', () => {
  it('reads a full link', () => {
    expect(
      parse(
        'name=Lake+Trail&date=2027-05-02&time=07:30&sport=TRAIL_RUNNING' +
          '&distance=42195&elevation=2500&location=Annecy' +
          '&link=Website|https://example.com/race' +
          '&link=' +
          encodeURIComponent('Registration|https://example.com/r?a=1|b') +
          '&source=example&ref=race-42&utm_source=example',
      ),
    ).toEqual({
      name: 'Lake Trail',
      date: '2027-05-02',
      time: '07:30',
      sport: 'TRAIL_RUNNING',
      distance: 42195,
      elevation: 2500,
      location: 'Annecy',
      links: [
        { label: 'Website', url: 'https://example.com/race' },
        // Cut at the first "|" only
        { label: 'Registration', url: 'https://example.com/r?a=1|b' },
      ],
      source: 'example',
      ref: 'race-42',
    });
  });

  it('needs a name and a real date', () => {
    expect(parse('date=2027-05-02')).toBeNull();
    expect(parse('name=%20&date=2027-05-02')).toBeNull();
    expect(parse('name=Race')).toBeNull();
    expect(parse('name=Race&date=2027-02-30')).toBeNull();
    expect(parse('name=Race&date=02/05/2027')).toBeNull();
  });

  it('drops invalid optional parameters instead of refusing the link', () => {
    expect(
      parse(
        'name=Race&date=2027-05-02&time=25:00&sport=CURLING&distance=-5' +
          '&elevation=abc&source=Not+A+Slug&ref=' +
          'x'.repeat(101),
      ),
    ).toEqual({ name: 'Race', date: '2027-05-02', links: [] });
  });

  it('bounds lengths and never keeps markup as anything but text', () => {
    const request = parse(
      `name=${'a'.repeat(150)}&date=2027-05-02&location=${'b'.repeat(201)}` +
        '&link=' +
        encodeURIComponent('<b>Site</b>|https://example.com'),
    );
    expect(request?.name).toHaveLength(100);
    expect(request?.location).toBeUndefined();
    expect(request?.links[0].label).toBe('<b>Site</b>');
  });

  it('keeps five https links at most', () => {
    const links = Array.from(
      { length: 7 },
      (_, index) => `&link=L${index}|https://example.com/${index}`,
    ).join('');
    expect(parse(`name=Race&date=2027-05-02${links}`)?.links).toHaveLength(5);
  });
});

describe('parseCompetitionLinkParam', () => {
  it('refuses links that are not https', () => {
    expect(parseCompetitionLinkParam('Site|http://example.com')).toBeNull();
    expect(parseCompetitionLinkParam('Site|javascript:alert(1)')).toBeNull();
    expect(
      parseCompetitionLinkParam('Site|data:text/html,<script>'),
    ).toBeNull();
    expect(parseCompetitionLinkParam('Site|not a url')).toBeNull();
    expect(parseCompetitionLinkParam('|')).toBeNull();
  });

  it('labels a bare URL with its host', () => {
    expect(parseCompetitionLinkParam('https://example.com/race')).toEqual({
      label: 'example.com',
      url: 'https://example.com/race',
    });
  });

  it('cleans line breaks from labels and caps them', () => {
    expect(
      parseCompetitionLinkParam('Web\nsite|https://example.com')?.label,
    ).toBe('Web site');
    expect(
      parseCompetitionLinkParam(`${'a'.repeat(81)}|https://example.com`),
    ).toBeNull();
  });
});

describe('competitionDetailsSchema', () => {
  it('takes ten links at most, https only', () => {
    const link = { label: 'Site', url: 'https://example.com' };
    expect(
      competitionDetailsSchema.safeParse({ links: Array(10).fill(link) })
        .success,
    ).toBe(true);
    expect(
      competitionDetailsSchema.safeParse({ links: Array(11).fill(link) })
        .success,
    ).toBe(false);
    expect(
      competitionDetailsSchema.safeParse({
        links: [{ label: 'Site', url: 'http://example.com' }],
      }).success,
    ).toBe(false);
  });
});

describe('competitionRequestOrigin', () => {
  it('names the host of the first link, else the source', () => {
    expect(
      competitionRequestOrigin({
        links: [{ label: 'Site', url: 'https://www.example.com/race' }],
        source: 'other',
      }),
    ).toBe('example.com');
    expect(competitionRequestOrigin({ links: [], source: 'other' })).toBe(
      'other',
    );
    expect(competitionRequestOrigin({ links: [] })).toBeNull();
  });
});
