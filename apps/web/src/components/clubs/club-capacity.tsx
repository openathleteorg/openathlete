import { Button } from '@/components/ui/button';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { purchaseChannel } from '@/utils/capacitor';

import {
  BillingInterval,
  ClubDetailDto,
  OFFERS,
  Offer,
  tierPrices,
} from '@openathlete/shared';

type Capacity = NonNullable<ClubDetailDto['capacity']>;

/** Where a club asks for the Club plan, until it can be paid online */
const CLUB_PLAN_EMAIL = 'contact@openathlete.org';

/** "12/30 athletes · 2/3 coaches": the club against its plan, for its staff */
export function ClubCapacityLine({ capacity }: { capacity: Capacity }) {
  if (capacity.maxAthletes === null) return null;
  return (
    <p className="text-sm text-muted-foreground" data-club-capacity>
      {capacity.maxStaff === null
        ? m.club_capacity_club({
            athletes: capacity.athletes,
            maxAthletes: capacity.maxAthletes,
          })
        : m.club_capacity({
            athletes: capacity.athletes,
            maxAthletes: capacity.maxAthletes,
            staff: capacity.staff,
            maxStaff: capacity.maxStaff,
          })}
    </p>
  );
}

/**
 * A club at the limit of the free plan, as its owner sees it: everyone
 * stays and everything runs, only new members are refused, and the Club
 * plan takes more. The mobile apps sell no Club plan and point to none:
 * they say the limit and nothing else.
 */
export function ClubLimitPanel({
  capacity,
  clubName,
}: {
  capacity: Capacity;
  clubName: string;
}) {
  const sells = purchaseChannel() === 'stripe' && capacity.plan === 'free';
  const club = OFFERS[Offer.CLUB];
  const price = new Intl.NumberFormat(getLocale(), {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 0,
  }).format((tierPrices(Offer.CLUB, BillingInterval.YEAR)[0] ?? 0) / 100);
  const mailto = `mailto:${CLUB_PLAN_EMAIL}?subject=${encodeURIComponent(
    m.club_upgrade_mail_subject({ club: clubName }),
  )}&body=${encodeURIComponent(m.club_upgrade_mail_body({ club: clubName }))}`;

  return (
    <div
      className="space-y-3 rounded-xl bg-muted px-4 py-3 text-sm text-pretty"
      data-club-limit
    >
      <p>
        {capacity.plan === 'free' &&
        capacity.maxAthletes !== null &&
        capacity.maxStaff !== null
          ? m.club_closed_owner({
              athletes: capacity.maxAthletes,
              staff: capacity.maxStaff,
            })
          : m.club_limit_toast()}
      </p>
      {sells && club.maxClubAthletes !== null && (
        <>
          <p>
            {m.club_limit_offer({
              clubAthletes: club.maxClubAthletes,
              price,
            })}
          </p>
          <Button size="sm" asChild>
            <a href={mailto} data-club-upgrade>
              {m.club_limit_cta()}
            </a>
          </Button>
        </>
      )}
    </div>
  );
}
