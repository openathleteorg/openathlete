import { describe, expect, it } from 'vitest';

import {
  owedSupportLetter,
  showsSupportCampaignBanner,
  supportCampaignLastDaysFrom,
  supportCampaignPhase,
  supportCampaignWindow,
  supportLetterDue,
  supportLetterFrom,
} from './support-campaign';

const DECEMBER = { start: '2026-12-01', end: '2026-12-31' };

describe('supportCampaignWindow', () => {
  it('needs both days, as days, the start first', () => {
    expect(supportCampaignWindow('2026-12-01', '2026-12-31')).toEqual(DECEMBER);
    expect(supportCampaignWindow(undefined, '2026-12-31')).toBeNull();
    expect(supportCampaignWindow('2026-12-01', undefined)).toBeNull();
    expect(supportCampaignWindow('', '')).toBeNull();
    expect(supportCampaignWindow('1 December', '2026-12-31')).toBeNull();
    expect(supportCampaignWindow('2026-13-01', '2026-12-31')).toBeNull();
    expect(supportCampaignWindow('2026-12-31', '2026-12-01')).toBeNull();
  });
});

describe('supportCampaignPhase', () => {
  it('runs from the first day to the last, both included', () => {
    expect(supportCampaignPhase(DECEMBER, '2026-11-30')).toBeNull();
    expect(supportCampaignPhase(DECEMBER, '2026-12-01')).toBe('running');
    expect(supportCampaignPhase(DECEMBER, '2026-12-27')).toBe('running');
    expect(supportCampaignPhase(DECEMBER, '2027-01-01')).toBeNull();
    expect(supportCampaignPhase(null, '2026-12-15')).toBeNull();
  });

  it('ends with its last days: from the 28th for an end on the 31st', () => {
    expect(supportCampaignLastDaysFrom(DECEMBER)).toBe('2026-12-28');
    expect(supportCampaignPhase(DECEMBER, '2026-12-28')).toBe('last-days');
    expect(supportCampaignPhase(DECEMBER, '2026-12-31')).toBe('last-days');
  });

  it('is all last days when shorter than them', () => {
    const short = { start: '2026-12-30', end: '2026-12-31' };
    expect(supportCampaignLastDaysFrom(short)).toBe('2026-12-30');
    expect(supportCampaignPhase(short, '2026-12-30')).toBe('last-days');
  });

  it('crosses a new year', () => {
    const window = { start: '2026-12-10', end: '2027-01-02' };
    expect(supportCampaignLastDaysFrom(window)).toBe('2026-12-30');
    expect(supportCampaignPhase(window, '2026-12-31')).toBe('last-days');
    expect(supportCampaignPhase(window, '2027-01-02')).toBe('last-days');
    expect(supportCampaignPhase(window, '2027-01-03')).toBeNull();
  });
});

describe('showsSupportCampaignBanner', () => {
  it('shows during the campaign to someone who never closed it', () => {
    expect(showsSupportCampaignBanner(DECEMBER, '2026-12-01', null)).toBe(true);
    expect(showsSupportCampaignBanner(DECEMBER, '2026-11-30', null)).toBe(
      false,
    );
    expect(showsSupportCampaignBanner(DECEMBER, '2027-01-01', null)).toBe(
      false,
    );
    expect(showsSupportCampaignBanner(null, '2026-12-15', null)).toBe(false);
  });

  it('stays closed, then comes back once for the last days', () => {
    const closedOn = '2026-12-03';
    expect(showsSupportCampaignBanner(DECEMBER, '2026-12-03', closedOn)).toBe(
      false,
    );
    expect(showsSupportCampaignBanner(DECEMBER, '2026-12-27', closedOn)).toBe(
      false,
    );
    expect(showsSupportCampaignBanner(DECEMBER, '2026-12-28', closedOn)).toBe(
      true,
    );
    // Closed again in the last days: gone for good
    expect(
      showsSupportCampaignBanner(DECEMBER, '2026-12-30', '2026-12-28'),
    ).toBe(false);
    expect(
      showsSupportCampaignBanner(DECEMBER, '2026-12-31', '2026-12-31'),
    ).toBe(false);
  });

  it('waits two weeks before asking a new account', () => {
    expect(
      showsSupportCampaignBanner(DECEMBER, '2026-12-17', null, '2026-12-04'),
    ).toBe(false);
    expect(
      showsSupportCampaignBanner(DECEMBER, '2026-12-17', null, '2026-12-03'),
    ).toBe(true);
  });

  it('forgets a banner closed during an earlier campaign', () => {
    const nextYear = { start: '2027-12-01', end: '2027-12-31' };
    expect(
      showsSupportCampaignBanner(nextYear, '2027-12-02', '2026-12-29'),
    ).toBe(true);
  });
});

describe('the letter of a campaign', () => {
  it('comes two weeks into the campaign, until it ends', () => {
    expect(supportLetterFrom(DECEMBER)).toBe('2026-12-15');
    expect(supportLetterDue(DECEMBER, '2026-12-14')).toBe(false);
    expect(supportLetterDue(DECEMBER, '2026-12-15')).toBe(true);
    expect(supportLetterDue(DECEMBER, '2026-12-31')).toBe(true);
    expect(supportLetterDue(DECEMBER, '2027-01-01')).toBe(false);
    expect(supportLetterDue(null, '2026-12-20')).toBe(false);
  });

  it('never comes in a campaign shorter than two weeks', () => {
    const short = { start: '2026-12-20', end: '2026-12-31' };
    expect(supportLetterFrom(short)).toBeNull();
    expect(supportLetterDue(short, '2026-12-31')).toBe(false);
  });

  const account = (createdOn: string, letterSeenOn: string | null = null) => ({
    createdOn,
    letterSeenOn,
  });

  it('is for accounts of thirty days or more', () => {
    // Thirty days before 15 December is 15 November
    expect(
      owedSupportLetter(DECEMBER, '2026-12-15', account('2026-11-15')),
    ).toBe(true);
    expect(
      owedSupportLetter(DECEMBER, '2026-12-15', account('2026-11-16')),
    ).toBe(false);
    // The account ages into it before the campaign ends
    expect(
      owedSupportLetter(DECEMBER, '2026-12-16', account('2026-11-16')),
    ).toBe(true);
  });

  it('is shown once a campaign, and again the year after', () => {
    expect(
      owedSupportLetter(
        DECEMBER,
        '2026-12-20',
        account('2026-01-01', '2026-12-15'),
      ),
    ).toBe(false);
    const nextYear = { start: '2027-12-01', end: '2027-12-31' };
    expect(
      owedSupportLetter(
        nextYear,
        '2027-12-15',
        account('2026-01-01', '2026-12-15'),
      ),
    ).toBe(true);
  });

  it('is not owed before its day, or without a campaign', () => {
    expect(
      owedSupportLetter(DECEMBER, '2026-12-10', account('2026-01-01')),
    ).toBe(false);
    expect(owedSupportLetter(null, '2026-12-20', account('2026-01-01'))).toBe(
      false,
    );
  });
});
