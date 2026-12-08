import {
  addUtcMonths,
  oncePeriodEnd,
  oncePeriodEndAfterRefund,
} from './once-payment';

const at = (iso: string) => new Date(iso);

describe('addUtcMonths', () => {
  it('adds calendar months, keeping the time of day', () => {
    expect(addUtcMonths(at('2026-12-12T10:30:00Z'), 12)).toEqual(
      at('2027-12-12T10:30:00Z'),
    );
    expect(addUtcMonths(at('2026-11-30T23:59:00Z'), 3)).toEqual(
      at('2027-02-28T23:59:00Z'),
    );
  });

  it('ends on the last day of a shorter month, leap years included', () => {
    expect(addUtcMonths(at('2027-01-31T08:00:00Z'), 1)).toEqual(
      at('2027-02-28T08:00:00Z'),
    );
    expect(addUtcMonths(at('2028-02-29T08:00:00Z'), 12)).toEqual(
      at('2029-02-28T08:00:00Z'),
    );
    expect(addUtcMonths(at('2027-02-28T08:00:00Z'), 12)).toEqual(
      at('2028-02-28T08:00:00Z'),
    );
  });

  it('goes back as well', () => {
    expect(addUtcMonths(at('2027-12-12T10:00:00Z'), -12)).toEqual(
      at('2026-12-12T10:00:00Z'),
    );
  });
});

describe('oncePeriodEnd', () => {
  const now = at('2026-12-12T10:00:00Z');

  it('runs twelve months from the payment', () => {
    expect(oncePeriodEnd(now, null, 12)).toEqual(at('2027-12-12T10:00:00Z'));
  });

  it('adds to a support still running: paying early loses nothing', () => {
    expect(oncePeriodEnd(now, at('2027-03-01T00:00:00Z'), 12)).toEqual(
      at('2028-03-01T00:00:00Z'),
    );
  });

  it('starts again from today after a support that ran out', () => {
    expect(oncePeriodEnd(now, at('2026-06-01T00:00:00Z'), 12)).toEqual(
      at('2027-12-12T10:00:00Z'),
    );
  });
});

describe('oncePeriodEndAfterRefund', () => {
  const now = at('2026-12-20T10:00:00Z');

  it('ends the support when the only payment is refunded', () => {
    expect(
      oncePeriodEndAfterRefund(now, at('2027-12-12T10:00:00Z'), 12),
    ).toEqual({ periodEnd: now, ended: true });
  });

  it('keeps the months of the other payments', () => {
    expect(
      oncePeriodEndAfterRefund(now, at('2028-12-12T10:00:00Z'), 12),
    ).toEqual({ periodEnd: at('2027-12-12T10:00:00Z'), ended: false });
  });
});
