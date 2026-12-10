import {
  ClubAPI,
  useChangeOrganisationMutation,
  useClubPlanCheckoutMutation,
} from '@/api/club';
import { useCurrentSubscription } from '@/api/subscription';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { m } from '@/paraglide/messages';
import { getLocale } from '@/paraglide/runtime';
import { clubPath } from '@/routes/paths';
import { downloadFile } from '@/utils/csv';
import { termsOfSaleUrl } from '@/utils/supporter';
import { Download } from 'lucide-react';
import { useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  ClubDetailDto,
  ORGANISATION_BILLINGS,
  ORGANISATION_CURRENCIES,
  ORGANISATION_TIERS,
  OrganisationBilling,
  OrganisationCurrency,
  OrganisationTier,
} from '@openathlete/shared';

type Billing = NonNullable<ClubDetailDto['billing']>;
type Capacity = NonNullable<ClubDetailDto['capacity']>;

/** Where an organisation larger than the last tier asks for a quote */
const QUOTE_EMAIL = 'contact@openathlete.org';

const BILLING_LABELS: Record<OrganisationBilling, () => string> = {
  monthly: m.organisation_billing_monthly,
  yearly: m.organisation_billing_yearly,
  flexible: m.organisation_billing_flexible,
};

/** "290 €/month excl. VAT": a tier's price, as the user's language writes it */
function organisationPriceLabel(
  tier: OrganisationTier,
  billing: OrganisationBilling,
  currency: OrganisationCurrency,
): string {
  const price = new Intl.NumberFormat(getLocale(), {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: 0,
  }).format(tier.prices[currency][billing] / 100);
  return billing === 'yearly'
    ? m.organisation_price_year({ price })
    : m.organisation_price_month({ price });
}

const organisationQuoteMail = (clubName: string) =>
  `mailto:${QUOTE_EMAIL}?subject=${encodeURIComponent(
    m.organisation_quote_mail_subject({ club: clubName }),
  )}`;

/**
 * Buying Organisation, or moving to another tier, for the owner of a club:
 * the tiers that take its athletes, how it is billed and in which currency.
 * A club on a plan paid online changes its price (prorated, in the currency
 * it already pays in); any other goes through Stripe's payment page. Web
 * only: the mobile apps sell no Organisation.
 */
export function OrganisationOffer({
  clubId,
  clubName,
  capacity,
  billing,
  upgradeOnly = false,
}: {
  clubId: number;
  clubName: string;
  capacity: Capacity;
  billing: Billing;
  /** A full club: only a larger tier helps, not its billing */
  upgradeOnly?: boolean;
}) {
  const checkout = useClubPlanCheckoutMutation(clubId);
  const change = useChangeOrganisationMutation(clubId);
  const { data: subscription } = useCurrentSubscription();
  const termsAtCheckout = Boolean(subscription?.termsAtCheckout);
  const current =
    capacity.plan === 'organisation' ? capacity.maxAthletes : null;
  // What the plan paid online bills now, or will once a switch is applied
  const currentBilling = billing.flexibleFrom
    ? 'flexible'
    : billing.organisationBilling;
  // A tier smaller than the club would leave it over its limit at once
  const tiers = ORGANISATION_TIERS.filter((tier) =>
    upgradeOnly
      ? tier.maxAthletes >= capacity.athletes && tier.maxAthletes !== current
      : tier.maxAthletes >= capacity.athletes || tier.maxAthletes === current,
  );
  // A subscriber starts from their plan as it is, so changing only the
  // billing takes one click; the full club's block offers the next tier
  const [maxAthletes, setMaxAthletes] = useState(
    () =>
      (upgradeOnly ? undefined : (current ?? undefined)) ??
      tiers.find((tier) => current === null || tier.maxAthletes > current)
        ?.maxAthletes ??
      tiers[0]?.maxAthletes,
  );
  const [period, setPeriod] = useState<OrganisationBilling>(
    () => currentBilling ?? 'monthly',
  );
  const [currency, setCurrency] = useState<OrganisationCurrency>(
    () => billing.currency ?? 'eur',
  );
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [termsMissing, setTermsMissing] = useState(false);
  const termsRef = useRef<HTMLButtonElement>(null);
  const tier = tiers.find((option) => option.maxAthletes === maxAthletes);
  const quote = (
    <a
      href={organisationQuoteMail(clubName)}
      className="text-sm underline underline-offset-4"
      data-organisation-quote
    >
      {m.organisation_quote()}
    </a>
  );

  // A plan paid by bank transfer has no Stripe price to change
  const sellable =
    billing.organisationPurchasable &&
    (billing.online || capacity.plan === 'free');
  if (!sellable || !tier) {
    return <div data-organisation-offer>{quote}</div>;
  }

  const pending = checkout.isPending || change.isPending;
  // Tier and billing change apart; the plan as it is has nothing to submit
  const unchanged =
    billing.online && tier.maxAthletes === current && period === currentBilling;
  // Leaving a running commitment for flexible billing waits for its end
  const commitmentEnd =
    billing.commitmentEndsAt && new Date(billing.commitmentEndsAt) > new Date()
      ? billing.commitmentEndsAt
      : null;
  const deferredTo =
    billing.online &&
    period === 'flexible' &&
    currentBilling !== 'flexible' &&
    commitmentEnd
      ? new Date(commitmentEnd).toLocaleDateString(getLocale(), {
          dateStyle: 'long',
        })
      : null;
  const priceLabel = organisationPriceLabel(tier, period, currency);
  const terms = !termsAtCheckout && { acceptTerms: true as const };

  const buy = async () => {
    if (!termsAtCheckout && !acceptTerms) {
      setTermsMissing(true);
      termsRef.current?.focus();
      return;
    }
    try {
      if (billing.online) {
        await change.mutateAsync({
          ...terms,
          maxAthletes: tier.maxAthletes,
          billing: period,
        });
        toast.success(m.organisation_changed({ athletes: tier.maxAthletes }));
        return;
      }
      const back = `${window.location.origin}${clubPath(clubId)}`;
      const { url } = await checkout.mutateAsync({
        ...terms,
        successUrl: `${back}&club_plan=success`,
        cancelUrl: back,
        organisation: {
          maxAthletes: tier.maxAthletes,
          billing: period,
          currency,
        },
      });
      window.location.href = url;
    } catch {
      toast.error(m.subscription_checkout_error());
    }
  };

  return (
    <div className="space-y-3 text-sm text-pretty" data-organisation-offer>
      {current === null && <p>{m.organisation_pitch()}</p>}
      <div className="flex flex-wrap gap-2">
        <Select
          value={String(tier.maxAthletes)}
          onValueChange={(value) => setMaxAthletes(Number(value))}
        >
          <SelectTrigger
            className="w-auto"
            aria-label={m.organisation_tier_label()}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {tiers.map((option) => (
              <SelectItem
                key={option.maxAthletes}
                value={String(option.maxAthletes)}
              >
                {option.maxAthletes === current
                  ? m.organisation_tier_current({
                      athletes: option.maxAthletes,
                    })
                  : m.organisation_tier_option({
                      athletes: option.maxAthletes,
                    })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={period}
          onValueChange={(value) => setPeriod(value as OrganisationBilling)}
        >
          <SelectTrigger
            className="w-auto"
            aria-label={m.organisation_billing_label()}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ORGANISATION_BILLINGS.map((option) => (
              <SelectItem key={option} value={option}>
                {BILLING_LABELS[option]()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {/* A plan paid online keeps the currency it is paid in */}
        {!billing.online && (
          <Select
            value={currency}
            onValueChange={(value) =>
              setCurrency(value as OrganisationCurrency)
            }
          >
            <SelectTrigger
              className="w-auto"
              aria-label={m.organisation_currency_label()}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ORGANISATION_CURRENCIES.map((option) => (
                <SelectItem key={option} value={option}>
                  {option.toUpperCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <p className="font-medium" data-organisation-price>
        {deferredTo
          ? m.organisation_price_from({ price: priceLabel, date: deferredTo })
          : priceLabel}
      </p>
      {!termsAtCheckout && (
        <>
          <div className="flex items-start gap-3">
            <Checkbox
              ref={termsRef}
              id="organisation-terms"
              className="mt-0.5"
              checked={acceptTerms}
              aria-invalid={termsMissing}
              aria-describedby={
                termsMissing ? 'organisation-terms-missing' : undefined
              }
              onCheckedChange={(checked) => {
                setAcceptTerms(checked === true);
                if (checked === true) setTermsMissing(false);
              }}
            />
            <Label
              htmlFor="organisation-terms"
              className="text-xs leading-relaxed font-normal text-muted-foreground"
            >
              {m.organisation_terms_consent()}
            </Label>
          </div>
          {termsMissing && (
            <p
              id="organisation-terms-missing"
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
          onClick={buy}
          disabled={pending || unchanged}
          data-organisation-buy
        >
          {pending
            ? m.loading()
            : current === null
              ? m.organisation_cta()
              : m.organisation_change_cta()}
        </Button>
        {quote}
      </div>
      <p className="text-xs text-muted-foreground">
        {m.organisation_vat_note()}{' '}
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
 * The full export of a club for its owner, streamed like the account
 * export. The format is the account export's, one entry per athlete
 * followed.
 */
export function ClubExportPanel({ clubId }: { clubId: number }) {
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      downloadFile(
        `openathlete-club-${clubId}-${new Date().toISOString().slice(0, 10)}.json`,
        await ClubAPI.exportClub(clubId),
      );
    } catch {
      toast.error(m.club_export_failed());
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-3 text-sm text-pretty" data-club-export>
      <p className="text-muted-foreground">{m.club_export_description()}</p>
      <Button
        size="sm"
        onClick={download}
        disabled={downloading}
        data-club-export-download
      >
        <Download className="size-4" />
        {downloading ? m.data_export_preparing() : m.club_export_download()}
      </Button>
    </div>
  );
}
