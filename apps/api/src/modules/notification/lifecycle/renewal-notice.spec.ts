import { renewalNoticeDue, renewalRef } from './renewal-notice';

const DAY = 24 * 60 * 60 * 1000;
const RENEWS = new Date('2027-10-19T08:00:00Z');

const state = (daysBefore: number, over: object = {}) => ({
  now: new Date(RENEWS.getTime() - daysBefore * DAY),
  renewsAt: RENEWS,
  cancelAtPeriodEnd: false,
  sentFor: [] as string[],
  ...over,
});

describe('renewalNoticeDue', () => {
  it('is owed from 45 days before the renewal, not earlier', () => {
    expect(renewalNoticeDue(state(60))).toBe(false);
    expect(renewalNoticeDue(state(45.5))).toBe(false);
    expect(renewalNoticeDue(state(45))).toBe(true);
    expect(renewalNoticeDue(state(31))).toBe(true);
  });

  it('still goes out late, until the renewal itself', () => {
    expect(renewalNoticeDue(state(10))).toBe(true);
    expect(renewalNoticeDue(state(0))).toBe(false);
    expect(renewalNoticeDue(state(-3))).toBe(false);
  });

  it('is sent once per renewal, and again the year after', () => {
    expect(renewalNoticeDue(state(40, { sentFor: [renewalRef(RENEWS)] }))).toBe(
      false,
    );
    expect(renewalNoticeDue(state(40, { sentFor: ['2026-10-19'] }))).toBe(true);
  });

  it('is not sent to someone who already cancelled', () => {
    expect(renewalNoticeDue(state(40, { cancelAtPeriodEnd: true }))).toBe(
      false,
    );
  });
});
