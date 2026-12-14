'use client';

import { API_URL, CONTACT_EMAIL } from '@/config';
import {
  TRAININGPEAKS_CHECKED_ON,
  TRAININGPEAKS_SOURCE,
  defaultOrganisationCurrency,
  formatPrice,
  trainingPeaksBasicYearly,
  trainingPeaksPremiumYearly,
} from '@/content/pricing';
import { useLocale, useMessageLocale } from '@/i18n/client';
import { m } from '@/paraglide/messages';
import { track } from '@/utils/analytics';
import { DATE_LOCALES, formatLongDate } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ORGANISATION_BILLINGS,
  ORGANISATION_BRAND_INCLUDED_FROM,
  ORGANISATION_CURRENCIES,
  ORGANISATION_TIERS,
  type OrganisationBilling,
  type OrganisationCurrency,
  organisationCosts,
  organisationTierFor,
} from '@openathlete/shared';

const LAST = ORGANISATION_TIERS[ORGANISATION_TIERS.length - 1].maxAthletes;
// One step past the last tier: "more than 1,000", on quote
const MAX_ATHLETES = LAST + 10;
const MAX_COACHES = 50;

const field =
  'h-11 w-full rounded-xl border border-border bg-white px-3.5 text-[0.95rem]';

/**
 * The one calculator of the Organisations page: a structure's athletes and
 * coaches give what it pays here (tier, brand, first year and the years
 * after) and what TrainingPeaks lists for the same team. Every amount comes
 * from libs/shared and content/pricing.
 */
export function OrganisationCalculator({
  placement,
  defaultAthletes = 300,
  defaultCoaches = 8,
}: {
  placement: string;
  defaultAthletes?: number;
  defaultCoaches?: number;
}) {
  const ml = useMessageLocale();
  const locale = useLocale();
  const intl = DATE_LOCALES[locale];
  const [athletes, setAthletes] = useState(defaultAthletes);
  const [coaches, setCoaches] = useState(defaultCoaches);
  const [billing, setBilling] = useState<OrganisationBilling>('monthly');
  const [currency, setCurrency] = useState<OrganisationCurrency>(
    defaultOrganisationCurrency(locale),
  );
  const [brand, setBrand] = useState(false);
  const [premium, setPremium] = useState(false);
  const [quote, setQuote] = useState<
    'closed' | 'open' | 'sending' | 'sent' | 'failed'
  >('closed');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const tier = athletes > LAST ? null : organisationTierFor(athletes);
  const brandIncluded =
    tier !== null && tier.maxAthletes >= ORGANISATION_BRAND_INCLUDED_FROM;
  const withBrand = brand || brandIncluded;
  const costs = tier
    ? organisationCosts(tier, { billing, currency, brand: withBrand })
    : null;
  const money = (cents: number) =>
    formatPrice(cents / 100, currency === 'eur' ? 'EUR' : 'USD', intl);
  const dollars = (amount: number) => formatPrice(amount, 'USD', intl);

  const report = (nextAthletes: number, nextCoaches: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () =>
        track('cost_calculator_changed', {
          athletes: nextAthletes,
          coaches: nextCoaches,
          placement,
          plan: 'organisation',
        }),
      800,
    );
  };

  const sendQuote = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setQuote('sending');
    try {
      const response = await fetch(`${API_URL}/organisation-quote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: form.get('email'),
          organisation: String(form.get('organisation')).trim() || undefined,
          athletes,
          coaches,
          locale,
        }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      track('quote_requested', { placement, athletes, coaches });
      setQuote('sent');
    } catch {
      setQuote('failed');
    }
  };

  const slider = (
    id: string,
    label: string,
    value: ReactNode,
    input: {
      min: number;
      max: number;
      step: number;
      value: number;
      onChange: (next: number) => void;
    },
  ) => (
    <div>
      <div className="flex items-end justify-between gap-4">
        <label
          htmlFor={id}
          className="text-sm font-medium text-muted-foreground"
        >
          {label}
        </label>
        <output
          htmlFor={id}
          className="text-3xl font-semibold tracking-[-0.03em] tabular-nums"
        >
          {value}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={input.min}
        max={input.max}
        step={input.step}
        value={input.value}
        onChange={(event) => input.onChange(Number(event.target.value))}
        className="mt-3 h-2 w-full cursor-pointer accent-ink"
      />
    </div>
  );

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

  const check = (
    label: string,
    checked: boolean,
    set: (next: boolean) => void,
    disabled = false,
  ) => (
    <label className="flex cursor-pointer items-start gap-3 text-[0.95rem] font-medium">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => set(event.target.checked)}
        className="mt-1 size-4 accent-ink"
      />
      <span>{label}</span>
    </label>
  );

  const line = (label: string, amount: string, note?: string) => (
    <div className="flex items-baseline justify-between gap-4">
      <p className="text-[0.95rem]">
        {label}
        {note && (
          <span className="block text-[0.78rem] text-muted-foreground">
            {note}
          </span>
        )}
      </p>
      <p className="shrink-0 font-semibold tabular-nums">{amount}</p>
    </div>
  );

  const billingLabel: Record<OrganisationBilling, string> = {
    monthly: m.organisation_sim_monthly({}, { locale: ml }),
    yearly: m.organisation_sim_yearly({}, { locale: ml }),
    flexible: m.organisation_sim_flexible({}, { locale: ml }),
  };

  return (
    <div
      className="rounded-3xl border border-border bg-white p-6 shadow-[0_30px_60px_-40px_rgb(5_12_52/0.45)] sm:p-8"
      data-organisation-calculator
    >
      <div className="grid gap-10 lg:grid-cols-2">
        <div className="grid content-start gap-6">
          {slider(
            `orgcalc-athletes-${placement}`,
            m.organisation_sim_athletes({}, { locale: ml }),
            tier
              ? athletes
              : m.organisation_sim_more({ athletes: LAST }, { locale: ml }),
            {
              min: 10,
              max: MAX_ATHLETES,
              step: 10,
              value: athletes,
              onChange: (next) => {
                setAthletes(next);
                report(next, coaches);
              },
            },
          )}
          {slider(
            `orgcalc-coaches-${placement}`,
            m.cost_coaches_label({}, { locale: ml }),
            coaches,
            {
              min: 2,
              max: MAX_COACHES,
              step: 1,
              value: coaches,
              onChange: (next) => {
                setCoaches(next);
                report(athletes, next);
              },
            },
          )}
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
          {check(
            brandIncluded
              ? m.orgcalc_brand_included(
                  { athletes: ORGANISATION_BRAND_INCLUDED_FROM },
                  { locale: ml },
                )
              : m.orgcalc_brand({}, { locale: ml }),
            withBrand,
            setBrand,
            brandIncluded,
          )}
        </div>

        <div className="grid content-start gap-5">
          <div className="rounded-2xl bg-paper p-5" data-orgcalc-ours>
            <p className="text-sm font-medium text-muted-foreground">
              OpenAthlete Organisation
            </p>
            {tier && costs ? (
              <>
                <p className="mt-1 font-semibold">
                  {m.cost_plan_organisation(
                    { athletes: tier.maxAthletes },
                    { locale: ml },
                  )}
                </p>
                <div className="mt-4 grid gap-2.5">
                  {line(
                    m.orgcalc_tier_monthly({}, { locale: ml }),
                    money(costs.tierMonthly),
                    billingLabel[billing],
                  )}
                  {withBrand &&
                    line(
                      m.orgcalc_brand_monthly({}, { locale: ml }),
                      brandIncluded
                        ? m.orgcalc_included({}, { locale: ml })
                        : money(costs.brandMonthly),
                    )}
                  {costs.brandSetup > 0 &&
                    line(
                      m.orgcalc_brand_setup({}, { locale: ml }),
                      money(costs.brandSetup),
                    )}
                </div>
                <div className="mt-4 grid gap-2.5 border-t border-border pt-4">
                  <div
                    className="flex items-baseline justify-between gap-4"
                    data-orgcalc-first-year
                  >
                    <p className="font-semibold">
                      {m.orgcalc_first_year({}, { locale: ml })}
                    </p>
                    <p className="text-2xl font-semibold tracking-[-0.03em] text-mint-strong tabular-nums">
                      {money(costs.firstYear)}
                    </p>
                  </div>
                  <div data-orgcalc-next-years>
                    {line(
                      m.orgcalc_next_years({}, { locale: ml }),
                      money(costs.nextYears),
                    )}
                  </div>
                </div>
                {billing === 'flexible' && (
                  <p className="mt-3 text-[0.78rem] text-muted-foreground">
                    {m.orgcalc_flexible_note({}, { locale: ml })}
                  </p>
                )}
              </>
            ) : (
              <p className="mt-2 font-medium">
                {m.organisation_sim_quote({ athletes: LAST }, { locale: ml })}
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-border p-5">
            <p className="text-sm font-medium text-muted-foreground">
              {m.orgcalc_tp_title({ coaches }, { locale: ml })}
            </p>
            <div className="mt-3 grid gap-2.5">
              <div data-orgcalc-tp-basic>
                {line(
                  m.orgcalc_tp_basic({}, { locale: ml }),
                  m.orgcalc_per_year(
                    {
                      price: dollars(
                        trainingPeaksBasicYearly(athletes, coaches),
                      ),
                    },
                    { locale: ml },
                  ),
                  m.orgcalc_tp_basic_note({}, { locale: ml }),
                )}
              </div>
              {premium && (
                <div data-orgcalc-tp-premium>
                  {line(
                    m.orgcalc_tp_premium({}, { locale: ml }),
                    m.orgcalc_per_year(
                      {
                        price: dollars(
                          trainingPeaksPremiumYearly(athletes, coaches),
                        ),
                      },
                      { locale: ml },
                    ),
                    m.orgcalc_tp_premium_note({}, { locale: ml }),
                  )}
                </div>
              )}
            </div>
            <div className="mt-4">
              {check(
                m.orgcalc_tp_premium_toggle({}, { locale: ml }),
                premium,
                setPremium,
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-8 border-t border-border pt-6">
        {quote === 'closed' ? (
          <button
            type="button"
            onClick={() => setQuote('open')}
            className="h-11 rounded-full bg-ink px-5 text-[0.95rem] font-semibold text-white"
          >
            {m.cost_quote_cta({}, { locale: ml })}
          </button>
        ) : quote === 'sent' ? (
          <p role="status" className="font-medium">
            {m.cost_quote_sent({}, { locale: ml })}
          </p>
        ) : (
          <form onSubmit={sendQuote} className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="email"
                name="email"
                required
                maxLength={254}
                autoComplete="email"
                aria-label={m.cost_quote_email({}, { locale: ml })}
                placeholder={m.cost_quote_email({}, { locale: ml })}
                className={field}
              />
              <input
                type="text"
                name="organisation"
                maxLength={120}
                autoComplete="organization"
                aria-label={m.cost_quote_org({}, { locale: ml })}
                placeholder={m.cost_quote_org({}, { locale: ml })}
                className={field}
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <button
                type="submit"
                disabled={quote === 'sending'}
                className="h-11 rounded-full bg-ink px-5 text-[0.95rem] font-semibold text-white disabled:opacity-70"
              >
                {m.cost_quote_send({}, { locale: ml })}
              </button>
              <p className="text-[0.78rem] text-muted-foreground">
                {m.cost_quote_privacy({}, { locale: ml })}
              </p>
            </div>
            {quote === 'failed' && (
              <p role="alert" className="text-[0.9rem] font-medium">
                {m.cost_quote_failed({}, { locale: ml })}{' '}
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="underline underline-offset-2"
                >
                  {CONTACT_EMAIL}
                </a>
              </p>
            )}
          </form>
        )}
        <p className="mt-5 text-[0.75rem] leading-relaxed text-muted-foreground">
          {m.orgcalc_footnote(
            { date: formatLongDate(TRAININGPEAKS_CHECKED_ON, locale) },
            { locale: ml },
          )}{' '}
          <a
            href={TRAININGPEAKS_SOURCE}
            target="_blank"
            rel="noopener nofollow"
            className="underline underline-offset-2 hover:no-underline"
          >
            TrainingPeaks
          </a>
          . {m.organisation_sim_vat({}, { locale: ml })}
        </p>
      </div>
    </div>
  );
}
