import { m } from '@/paraglide/messages';
import { purchaseChannel } from '@/utils/capacitor';
import { clubPlanPrice } from '@/utils/club-plan';

import {
  ClubDetailDto,
  OFFERS,
  Offer,
  nextOrganisationTier,
} from '@openathlete/shared';

import { ClubPlanBuy } from './club-plan';
import { OrganisationOffer } from './organisation-plan';

type Capacity = NonNullable<ClubDetailDto['capacity']>;

/** "12/30 athletes · 2/3 coaches": the club against its plan, for its staff */
export function ClubCapacityLine({ capacity }: { capacity: Capacity }) {
  if (capacity.maxAthletes === null) return null;
  return (
    <p className="text-sm text-muted-foreground" data-club-capacity>
      {capacity.maxStaff === null
        ? // The mobile apps name no plan they do not sell
          (purchaseChannel() === 'stripe'
            ? m.club_capacity_club
            : m.club_capacity_athletes)({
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
  clubId,
  capacity,
  clubName,
  billing,
}: {
  clubId: number;
  capacity: Capacity;
  clubName: string;
  billing: ClubDetailDto['billing'];
}) {
  const web = purchaseChannel() === 'stripe';
  const sells = web && capacity.plan === 'free';
  const club = OFFERS[Offer.CLUB];
  // Beyond its tier, an Organisation is offered the next one, or a quote
  const next =
    capacity.plan === 'organisation' && capacity.maxAthletes !== null
      ? nextOrganisationTier(capacity.maxAthletes)
      : null;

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
          : capacity.plan === 'organisation' &&
              capacity.maxAthletes !== null &&
              web
            ? next
              ? m.organisation_full({
                  athletes: capacity.maxAthletes,
                  next: next.maxAthletes,
                })
              : m.organisation_full_quote({ athletes: capacity.maxAthletes })
            : m.club_limit_toast()}
      </p>
      {sells && club.maxClubAthletes !== null && (
        <>
          <p>
            {m.club_limit_offer({
              clubAthletes: club.maxClubAthletes,
              price: clubPlanPrice(),
            })}
          </p>
          <ClubPlanBuy clubId={clubId} clubName={clubName} billing={billing} />
        </>
      )}
      {/* The Club plan and Organisation, beyond the limits of each */}
      {web &&
        billing &&
        (capacity.plan !== 'free' || billing.organisationPurchasable) && (
          <OrganisationOffer
            clubId={clubId}
            clubName={clubName}
            capacity={capacity}
            billing={billing}
            upgradeOnly
          />
        )}
    </div>
  );
}
