/**
 * A one-time Supporter payment buys a fixed number of months, with nothing
 * to renew: these are its dates. Pure, in UTC.
 */

/**
 * `months` calendar months after `date` (before, when negative). A day the
 * target month does not have becomes its last one: 31 January plus one
 * month is the last day of February.
 */
export function addUtcMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

/**
 * When the support ends after a payment at `now`: the months are added to
 * what is left of a support still running, so paying early loses nothing.
 */
export function oncePeriodEnd(
  now: Date,
  runningUntil: Date | null,
  months: number,
): Date {
  const from = runningUntil && runningUntil > now ? runningUntil : now;
  return addUtcMonths(from, months);
}

/**
 * When the support ends once a payment is refunded in full: its months are
 * taken back. `ended` when nothing is left to run.
 */
export function oncePeriodEndAfterRefund(
  now: Date,
  periodEnd: Date,
  months: number,
): { periodEnd: Date; ended: boolean } {
  const shortened = addUtcMonths(periodEnd, -months);
  return shortened > now
    ? { periodEnd: shortened, ended: false }
    : { periodEnd: now, ended: true };
}

/**
 * Whether a one-time payment has run out of months. Its row may still say
 * active for up to an hour, until the job that settles statuses passes:
 * whoever reads rights from a row asks this too.
 */
export function oncePaymentLapsed(
  row: { billingInterval: string | null; currentPeriodEnd: Date | null },
  now: Date,
): boolean {
  return (
    row.billingInterval === 'once' &&
    (row.currentPeriodEnd === null || row.currentPeriodEnd <= now)
  );
}
