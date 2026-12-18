import { getLocale } from '@/paraglide/runtime';
import { useEffect, useRef } from 'react';

import { CLUB_PLAN_PRICE_CENTS } from '@openathlete/shared';

/** How long the app waits for Stripe to confirm a payment just made */
const CONFIRM_TRIES = 6;
const CONFIRM_EVERY_MS = 2_000;

/** The yearly price of the Club plan, as the user's language writes it */
export const clubPlanPrice = () =>
  new Intl.NumberFormat(getLocale(), {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 0,
  }).format(CLUB_PLAN_PRICE_CENTS / 100);

/** Asks the club again while Stripe confirms a payment just made */
export function useClubPlanConfirmation(
  waiting: boolean,
  refetch: () => unknown,
) {
  const tries = useRef(0);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      tries.current += 1;
      if (tries.current > CONFIRM_TRIES) {
        window.clearInterval(timer);
        return;
      }
      void refetch();
    }, CONFIRM_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [waiting, refetch]);
}
