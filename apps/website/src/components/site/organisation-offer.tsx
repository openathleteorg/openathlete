'use client';

import { buttonStyles } from '@/components/site/button';
import { TrackedLink } from '@/components/site/tracked-link';
import { defaultOrganisationCurrency, formatPrice } from '@/content/pricing';
import { useLocale, useMessageLocale } from '@/i18n/client';
import { signupUrl } from '@/lib/links';
import { m } from '@/paraglide/messages';
import { track } from '@/utils/analytics';
import { DATE_LOCALES } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import { useEffect, useRef, useState } from 'react';

import {
  ORGANISATION_BILLINGS,
  ORGANISATION_CURRENCIES,
  ORGANISATION_TIERS,
  type OrganisationBilling,
  type OrganisationCurrency,
  organisationTierFor,
} from '@openathlete/shared';

/** Where a structure above the last tier asks for a quote */
const QUOTE_MAIL = 'mailto:contact@openathlete.org?subject=Organisation';
const CLUBS_SETTINGS = '/dashboard/settings?tab=clubs';

const LAST = ORGANISATION_TIERS[ORGANISATION_TIERS.length - 1].maxAthletes;
const MIN = 10;
// One step past the last tier: "more than 1,000", on quote
const MAX = LAST + 10;

/**
 * The Organisation simulator: a number of athletes gives its tier and the
 * price, excluding VAT, in euros or dollars, by how it is billed. The price
 * is the tier's, never so much per athlete.
 */
export function OrganisationSimulator({ placement }: { placement: string }) {
  const ml = useMessageLocale();
  const locale = useLocale();
  const intl = DATE_LOCALES[locale];
  const id = `organisation-athletes-${placement}`;
  const [athletes, setAthletes] = useState(120);
  const [billing, setBilling] = useState<OrganisationBilling>('monthly');
  const [currency, setCurrency] = useState<OrganisationCurrency>(
    defaultOrganisationCurrency(locale),
  );
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const tier = athletes > LAST ? null : organisationTierFor(athletes);
  const billingLabel: Record<OrganisationBilling, string> = {
    monthly: m.organisation_sim_monthly({}, { locale: ml }),
    yearly: m.organisation_sim_yearly({}, { locale: ml }),
    flexible: m.organisation_sim_flexible({}, { locale: ml }),
  };

  const onAthletes = (value: number) => {
    setAthletes(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () =>
        track('pricing_tier_changed', {
          placement,
          plan: 'organisation',
          tier:
            value > LAST ? 'quote' : organisationTierFor(value)?.maxAthletes,
        }),
      800,
    );
  };

  const toggle = <T extends string>(
    label: string,
    options: readonly T[],
    value: T,
    set: (next: T) => void,
    text: (option: T) => string,
  ) => (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          onClick={() => set(option)}
          className={cn(
            'rounded-full border px-3.5 py-1.5 text-[0.85rem] font-medium transition-colors',
            value === option
              ? 'border-ink bg-ink text-white'
              : 'border-border bg-white hover:border-ink/40',
          )}
        >
          {text(option)}
        </button>
      ))}
    </div>
  );

  return (
    <div
      className="rounded-3xl border border-border bg-white p-6 shadow-[0_30px_60px_-40px_rgb(5_12_52/0.45)] sm:p-8"
      data-organisation-simulator
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <label
          htmlFor={id}
          className="text-sm font-medium text-muted-foreground"
        >
          {m.organisation_sim_athletes({}, { locale: ml })}
        </label>
        <output
          htmlFor={id}
          className="text-4xl font-semibold tracking-[-0.03em] tabular-nums"
        >
          {tier
            ? athletes
            : m.organisation_sim_more({ athletes: LAST }, { locale: ml })}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={MIN}
        max={MAX}
        step={10}
        value={athletes}
        onChange={(event) => onAthletes(Number(event.target.value))}
        className="mt-4 h-2 w-full cursor-pointer accent-ink"
      />

      <div className="mt-6 grid gap-3">
        {toggle(
          m.organisation_sim_billing({}, { locale: ml }),
          ORGANISATION_BILLINGS,
          billing,
          setBilling,
          (option) => billingLabel[option],
        )}
        {toggle(
          m.organisation_sim_currency({}, { locale: ml }),
          ORGANISATION_CURRENCIES,
          currency,
          setCurrency,
          (option) => option.toUpperCase(),
        )}
      </div>

      <div className="mt-6 flex items-center justify-between gap-4 rounded-2xl bg-paper p-4">
        {tier ? (
          <>
            <p className="font-semibold">
              {m.organisation_sim_tier(
                { athletes: tier.maxAthletes },
                { locale: ml },
              )}
            </p>
            <p className="text-right" data-organisation-price>
              <span className="text-3xl font-semibold tracking-[-0.03em] text-mint-strong tabular-nums">
                {formatPrice(
                  tier.prices[currency][billing] / 100,
                  currency === 'eur' ? 'EUR' : 'USD',
                  intl,
                )}
              </span>
              <span className="block text-[0.75rem] text-muted-foreground">
                {billing === 'yearly'
                  ? m.organisation_sim_per_year({}, { locale: ml })
                  : m.organisation_sim_per_month({}, { locale: ml })}
              </span>
            </p>
          </>
        ) : (
          <p className="font-medium">
            {m.organisation_sim_quote({ athletes: LAST }, { locale: ml })}
          </p>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-4">
        {tier ? (
          <TrackedLink
            href={signupUrl(`${placement}_organisation`, CLUBS_SETTINGS)}
            event="cta_clicked"
            properties={{
              placement: `${placement}_organisation`,
              cta: 'signup',
            }}
            className={buttonStyles({ variant: 'primary', size: 'lg' })}
          >
            {m.organisation_sim_cta({}, { locale: ml })}
          </TrackedLink>
        ) : null}
        <a
          href={QUOTE_MAIL}
          className="font-medium underline underline-offset-4 hover:no-underline"
        >
          {m.organisation_sim_quote_cta({}, { locale: ml })}
        </a>
      </div>
      <p className="mt-5 text-[0.75rem] leading-relaxed text-muted-foreground">
        {m.organisation_sim_vat({}, { locale: ml })}
      </p>
    </div>
  );
}
