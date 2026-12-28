import {
  useCancelClubPlanMutation,
  useClubPlanCheckoutMutation,
  useClubPlanPortalMutation,
  useResumeClubPlanMutation,
} from '@/api/club';
import { useCurrentSubscription } from '@/api/subscription';
import { ConfirmAction } from '@/components/confirm-action';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { clubPath } from '@/routes/paths';
import { clubPlanPrice } from '@/utils/club-plan';
import { supporterPriceLabel, termsOfSaleUrl } from '@/utils/supporter';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import {
  BillingInterval,
  CLUB_PLAN_PRICE_CENTS,
  ClubDetailDto,
  OFFERS,
  Offer,
} from '@openathlete/shared';

import { OrganisationOffer } from './organisation-plan';

type Billing = NonNullable<ClubDetailDto['billing']>;
type Capacity = NonNullable<ClubDetailDto['capacity']>;

/** Where a club asks to pay the Club plan by bank transfer */
const CLUB_PLAN_EMAIL = 'contact@openathlete.org';

const day = (date: Date) =>
  new Date(date).toLocaleDateString(getLocale(), { dateStyle: 'long' });

const clubUrl = (clubId: number) =>
  `${window.location.origin}${clubPath(clubId)}`;

/** A mail to ask for the Club plan and pay it by bank transfer */
const transferMail = (clubName: string) =>
  `mailto:${CLUB_PLAN_EMAIL}?subject=${encodeURIComponent(
    m.club_upgrade_mail_subject({ club: clubName }),
  )}&body=${encodeURIComponent(m.club_upgrade_mail_body({ club: clubName }))}`;

/**
 * Buying the Club plan, as the owner of a club on the free plan sees it:
 * the payment page of Stripe (card or SEPA debit), or a mail to pay by
 * bank transfer. Web only: the mobile apps sell no Club plan.
 */
export function ClubPlanBuy({
  clubId,
  clubName,
  billing,
}: {
  clubId: number;
  clubName: string;
  billing: Billing | null;
}) {
  const checkout = useClubPlanCheckoutMutation(clubId);
  const { data: subscription } = useCurrentSubscription();
  const termsAtCheckout = Boolean(subscription?.termsAtCheckout);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [termsMissing, setTermsMissing] = useState(false);
  const termsRef = useRef<HTMLButtonElement>(null);

  // Until Stripe has the plan's price, a club asks for it by mail
  if (!billing?.purchasable) {
    return (
      <Button size="sm" asChild>
        <a href={transferMail(clubName)} data-club-upgrade>
          {m.club_limit_cta()}
        </a>
      </Button>
    );
  }

  const pay = async () => {
    // The button always answers: it says what is missing
    if (!termsAtCheckout && !acceptTerms) {
      setTermsMissing(true);
      termsRef.current?.focus();
      return;
    }
    const back = clubUrl(clubId);
    try {
      const { url } = await checkout.mutateAsync({
        ...(!termsAtCheckout && { acceptTerms: true as const }),
        successUrl: `${back}&club_plan=success`,
        cancelUrl: back,
      });
      window.location.href = url;
    } catch {
      toast.error(m.subscription_checkout_error());
    }
  };

  return (
    <div className="space-y-3" data-club-plan-buy>
      {!termsAtCheckout && (
        <>
          <div className="flex items-start gap-3">
            <Checkbox
              ref={termsRef}
              id="club-plan-terms"
              className="mt-0.5"
              checked={acceptTerms}
              aria-invalid={termsMissing}
              aria-describedby={
                termsMissing ? 'club-plan-terms-missing' : undefined
              }
              onCheckedChange={(checked) => {
                setAcceptTerms(checked === true);
                if (checked === true) setTermsMissing(false);
              }}
            />
            <Label
              htmlFor="club-plan-terms"
              className="text-xs leading-relaxed font-normal text-muted-foreground"
            >
              {m.supporter_terms_consent()}
            </Label>
          </div>
          {termsMissing && (
            <p
              id="club-plan-terms-missing"
              role="alert"
              className="text-xs text-destructive"
            >
              {m.supporter_terms_required()}
            </p>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          size="sm"
          onClick={pay}
          disabled={checkout.isPending}
          data-club-upgrade
        >
          {checkout.isPending
            ? m.loading()
            : m.club_plan_cta({
                price: supporterPriceLabel(
                  BillingInterval.YEAR,
                  CLUB_PLAN_PRICE_CENTS,
                ),
              })}
        </Button>
        <a
          href={transferMail(clubName)}
          className="text-sm underline underline-offset-4"
          data-club-plan-transfer
        >
          {m.club_plan_transfer()}
        </a>
      </div>
      <p className="text-sm text-pretty" data-club-plan-individual>
        {m.club_plan_individual_note()}
      </p>
      <p className="text-xs text-pretty text-muted-foreground">
        {m.club_plan_pay_note()}{' '}
        <a
          href={termsOfSaleUrl()}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-4"
        >
          {m.supporter_terms_link()}
        </a>
      </p>
    </div>
  );
}

/**
 * The plan of a club, for its owner: what the free plan takes and how to
 * move to Club, or the Club plan with its renewal, its invoices and the
 * way to stop it. Web only.
 */
export function ClubPlanPanel({
  clubId,
  clubName,
  capacity,
  billing,
}: {
  clubId: number;
  clubName: string;
  capacity: Capacity;
  billing: Billing;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  // The renewal notice links here with the cancellation open
  const [cancelOpen, setCancelOpen] = useState(
    () => searchParams.get('cancel') === '1',
  );
  const portal = useClubPlanPortalMutation(clubId);
  const cancel = useCancelClubPlanMutation(clubId);
  const resume = useResumeClubPlanMutation(clubId);
  const club = OFFERS[Offer.CLUB];
  const organisation = capacity.plan === 'organisation';
  const onClub = capacity.plan !== 'free' || billing.online;
  const until = billing.currentPeriodEnd ? day(billing.currentPeriodEnd) : null;
  // An Organisation paid monthly stops at the end of the year it committed to
  const committed =
    billing.commitmentEndsAt && !billing.cancelAtPeriodEnd
      ? day(billing.commitmentEndsAt)
      : null;
  const ends = committed ?? until;
  const flexibleFrom =
    billing.flexibleFrom && !billing.cancelAtPeriodEnd
      ? day(billing.flexibleFrom)
      : null;
  // Organisation on top of the Club plan, or another tier: only a plan paid
  // online changes its price; one paid by transfer asks by mail
  const offer = (
    <OrganisationOffer
      clubId={clubId}
      clubName={clubName}
      capacity={capacity}
      billing={billing}
    />
  );

  const openPortal = async () => {
    try {
      const { url } = await portal.mutateAsync(clubUrl(clubId));
      window.location.href = url;
    } catch {
      toast.error(m.club_save_failed());
    }
  };

  // Back from the payment page: said once, then gone from the address
  const paid = searchParams.get('club_plan') === 'success';
  const thanked = useRef(false);
  useEffect(() => {
    if (!paid || !onClub || thanked.current) return;
    thanked.current = true;
    toast.success(m.club_plan_success({ club: clubName }));
    const next = new URLSearchParams(searchParams);
    next.delete('club_plan');
    setSearchParams(next, { replace: true });
  }, [paid, onClub, clubName, searchParams, setSearchParams]);

  if (!onClub) {
    return (
      <div className="space-y-3 text-sm text-pretty" data-club-plan="free">
        {paid ? (
          <p role="status">{m.club_plan_pending()}</p>
        ) : (
          <>
            {capacity.maxAthletes !== null && capacity.maxStaff !== null && (
              <p>
                {m.club_plan_free({
                  athletes: capacity.maxAthletes,
                  staff: capacity.maxStaff,
                })}
              </p>
            )}
            {club.maxClubAthletes !== null && (
              <p className="text-muted-foreground">
                {m.club_limit_offer({
                  clubAthletes: club.maxClubAthletes,
                  price: clubPlanPrice(),
                })}
              </p>
            )}
            <ClubPlanBuy
              clubId={clubId}
              clubName={clubName}
              billing={billing}
            />
            {billing.organisationPurchasable && (
              <div className="border-t pt-3">
                <p className="font-medium">{m.organisation_title()}</p>
                {offer}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div
      className="space-y-3 text-sm text-pretty"
      data-club-plan={organisation ? 'organisation' : 'club'}
    >
      {organisation && (
        <p className="font-medium">
          {capacity.maxAthletes === null
            ? m.organisation_current_open()
            : m.organisation_current({ athletes: capacity.maxAthletes })}
        </p>
      )}
      <p>
        {organisation
          ? billing.cancelAtPeriodEnd && until
            ? m.organisation_ends({ date: until })
            : until
              ? m.organisation_renews({ date: until })
              : null
          : !billing.online
            ? until
              ? m.club_plan_granted({ date: until })
              : m.club_plan_granted_open()
            : billing.cancelAtPeriodEnd && until
              ? m.club_plan_ends({ date: until })
              : until
                ? m.club_plan_renews({ date: until })
                : m.club_plan_granted_open()}
      </p>
      {organisation && <p>{m.organisation_follow_free()}</p>}
      {/* Paid by the year, the renewal date already says it */}
      {committed && committed !== until && (
        <p>{m.organisation_commitment({ date: committed })}</p>
      )}
      {flexibleFrom && (
        <p data-organisation-flexible-from>
          {m.organisation_flexible_from({ date: flexibleFrom })}
        </p>
      )}
      {billing.pastDue && (
        <p role="alert" className="text-destructive">
          {m.club_plan_past_due()}
        </p>
      )}
      {billing.online && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={openPortal}
            disabled={portal.isPending}
            data-club-plan-manage
          >
            {m.club_plan_manage()}
          </Button>
          {billing.cancelAtPeriodEnd ? (
            <Button
              size="sm"
              variant="outline"
              disabled={resume.isPending}
              onClick={() =>
                resume.mutate(undefined, {
                  onSuccess: () => toast.success(m.club_plan_resume_done()),
                  onError: () => toast.error(m.club_save_failed()),
                })
              }
              data-club-plan-resume
            >
              {m.club_plan_resume()}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setCancelOpen(true)}
              data-club-plan-cancel
            >
              {m.club_plan_cancel()}
            </Button>
          )}
        </div>
      )}
      <ConfirmAction
        // Only where the button is: a plan Stripe renews, not set to end
        open={cancelOpen && billing.online && !billing.cancelAtPeriodEnd}
        onClose={() => setCancelOpen(false)}
        title={m.club_plan_cancel()}
        message={
          ends
            ? (organisation
                ? m.organisation_cancel_confirm
                : m.club_plan_cancel_confirm)({ date: ends })
            : m.club_plan_cancel()
        }
        isLoading={cancel.isPending}
        onConfirm={() =>
          cancel.mutate(undefined, {
            onSuccess: () => {
              setCancelOpen(false);
              toast.success(m.club_plan_cancel_done());
            },
            onError: () => toast.error(m.club_save_failed()),
          })
        }
      />
      {!billing.cancelAtPeriodEnd && (
        <div className="border-t pt-3">
          <p className="font-medium">{m.organisation_title()}</p>
          {offer}
        </div>
      )}
    </div>
  );
}
