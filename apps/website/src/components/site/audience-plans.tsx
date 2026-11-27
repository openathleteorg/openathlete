'use client';

import {
  CLUB_ATHLETES,
  CLUB_FREE_ATHLETES,
  CLUB_FREE_STAFF,
  CLUB_YEARLY_EUR,
  COACH_ATHLETES,
  COACH_MONTHLY_EUR,
  COACH_PRO_MONTHLY_EUR,
  COACH_PRO_YEARLY_EUR,
  COACH_TRIAL_LENGTH_DAYS,
  COACH_YEARLY_EUR,
  CONTACT_EMAIL,
  FREE_COACHED_ATHLETES,
  MIGRATION_CODE,
} from '@/config';
import { formatPrice } from '@/content/pricing';
import { useLocale, useMessageLocale } from '@/i18n/client';
import { signupUrl } from '@/lib/links';
import { m } from '@/paraglide/messages';
import { track } from '@/utils/analytics';
import { DATE_LOCALES } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import { Check } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

import { buttonStyles } from './button';
import { PricingPlans } from './pricing-plans';
import { TrackedLink } from './tracked-link';

export type Audience = 'athletes' | 'coaches' | 'clubs';
const AUDIENCES: Audience[] = ['athletes', 'coaches', 'clubs'];

/** Sign-up lands on the clubs settings, where the club is created */
const CLUBS_SETTINGS = '/dashboard/settings?tab=clubs';

type Period = 'monthly' | 'yearly';

function Feature({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5 text-[0.92rem]">
      <Check className="mt-0.5 size-4 shrink-0 text-mint-strong" />
      <span>{children}</span>
    </li>
  );
}

function Plan({
  name,
  pitch,
  price,
  suffix,
  features,
  badge,
  highlight = false,
  children,
}: {
  name: string;
  pitch: string;
  price: string;
  suffix: string;
  features: string[];
  badge?: string;
  highlight?: boolean;
  /** The call to action, and what goes under it */
  children: ReactNode;
}) {
  return (
    <article
      className={cn(
        'relative flex flex-col overflow-hidden rounded-3xl p-7',
        highlight
          ? 'bg-ink text-white shadow-[0_40px_80px_-30px_rgb(5_12_52/0.6)]'
          : 'border border-border bg-white',
      )}
    >
      {highlight && (
        <div className="brand-gradient absolute inset-x-0 top-0 h-1" />
      )}
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">{name}</h3>
        {badge && (
          <span
            className={cn(
              'rounded-full px-2.5 py-1 text-[0.72rem] font-medium',
              highlight ? 'bg-white/10' : 'bg-mint/25 text-mint-strong',
            )}
          >
            {badge}
          </span>
        )}
      </div>
      <p
        className={cn(
          'mt-1 text-[0.92rem]',
          highlight ? 'text-white/65' : 'text-muted-foreground',
        )}
      >
        {pitch}
      </p>
      <p className="mt-6 flex items-baseline gap-1.5">
        <span className="text-5xl font-semibold tracking-[-0.04em]">
          {price}
        </span>
        <span
          className={cn(
            'text-sm',
            highlight ? 'text-white/65' : 'text-muted-foreground',
          )}
        >
          {suffix}
        </span>
      </p>
      <ul className={cn('mt-7 grid gap-3', highlight && '[&_svg]:text-mint')}>
        {features.map((feature) => (
          <Feature key={feature}>{feature}</Feature>
        ))}
      </ul>
      <div className="flex-1" />
      {children}
    </article>
  );
}

/** Free, Coach and Coach Pro: a fixed price by the size of the group */
export function CoachPlans({ placement }: { placement: string }) {
  const ml = useMessageLocale();
  const intl = DATE_LOCALES[useLocale()];
  const [period, setPeriod] = useState<Period>('yearly');
  const price = (amount: number) => formatPrice(amount, 'EUR', intl);
  const suffix =
    period === 'yearly'
      ? m.plans_per_year({}, { locale: ml })
      : m.plans_per_month({}, { locale: ml });
  const vars = {
    free: FREE_COACHED_ATHLETES,
    coach: COACH_ATHLETES,
    days: COACH_TRIAL_LENGTH_DAYS,
  };
  const cta = (plan: string, variant: 'secondary' | 'light') => (
    <TrackedLink
      href={signupUrl(`${placement}_plan_${plan}`)}
      event="cta_clicked"
      properties={{ placement, cta: 'signup', plan }}
      className={buttonStyles({ variant, className: 'mt-8 w-full' })}
    >
      {m.coachplans_cta({}, { locale: ml })}
    </TrackedLink>
  );

  return (
    <div data-coach-plans>
      <div className="flex justify-center">
        <div
          role="radiogroup"
          className="inline-flex items-center rounded-full border border-border bg-white p-1 shadow-[0_1px_2px_rgb(5_12_52/0.05)]"
        >
          {(['monthly', 'yearly'] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={period === option}
              onClick={() => {
                setPeriod(option);
                track('pricing_period_changed', { period: option, placement });
              }}
              className={cn(
                'flex h-9 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors',
                period === option
                  ? 'bg-ink text-white'
                  : 'text-ink/70 hover:text-ink',
              )}
            >
              {option === 'monthly'
                ? m.plans_monthly({}, { locale: ml })
                : m.plans_yearly({}, { locale: ml })}
              {option === 'yearly' && (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-px text-[0.68rem]',
                    period === 'yearly'
                      ? 'bg-mint text-ink'
                      : 'bg-mint/25 text-mint-strong',
                  )}
                >
                  {m.plans_yearly_save({}, { locale: ml })}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-10 grid items-stretch gap-5 lg:grid-cols-3">
        <Plan
          name={m.plans_free_name({}, { locale: ml })}
          pitch={m.coachplans_free_pitch({}, { locale: ml })}
          price={price(0)}
          suffix={m.plans_forever({}, { locale: ml })}
          features={[
            m.coachplans_free_1(vars, { locale: ml }),
            m.coachplans_free_2({}, { locale: ml }),
            m.coachplans_free_3({}, { locale: ml }),
            m.coachplans_free_4({}, { locale: ml }),
          ]}
        >
          {cta('free', 'secondary')}
        </Plan>
        <Plan
          highlight
          name="Coach"
          pitch={m.coachplans_coach_pitch({}, { locale: ml })}
          badge={m.coachplans_coach_badge(vars, { locale: ml })}
          price={price(
            period === 'yearly' ? COACH_YEARLY_EUR : COACH_MONTHLY_EUR,
          )}
          suffix={suffix}
          features={[
            m.coachplans_coach_1(vars, { locale: ml }),
            m.coachplans_coach_2({}, { locale: ml }),
            m.coachplans_coach_3({}, { locale: ml }),
            m.coachplans_coach_4({}, { locale: ml }),
          ]}
        >
          {cta('coach', 'light')}
          <p className="mt-3 text-center text-[0.75rem] text-white/55">
            {m.coachplans_vat({}, { locale: ml })}
          </p>
        </Plan>
        <Plan
          name="Coach Pro"
          pitch={m.coachplans_pro_pitch({}, { locale: ml })}
          price={price(
            period === 'yearly' ? COACH_PRO_YEARLY_EUR : COACH_PRO_MONTHLY_EUR,
          )}
          suffix={suffix}
          features={[
            m.coachplans_pro_1({}, { locale: ml }),
            m.coachplans_pro_2({}, { locale: ml }),
            m.coachplans_pro_3({}, { locale: ml }),
          ]}
        >
          {cta('coach_pro', 'secondary')}
          <p className="mt-3 text-center text-[0.75rem] text-muted-foreground">
            {m.coachplans_vat({}, { locale: ml })}
          </p>
        </Plan>
      </div>

      <div className="mx-auto mt-8 max-w-3xl space-y-2 text-center text-[0.92rem] text-muted-foreground">
        <p>{m.coachplans_trial_note(vars, { locale: ml })}</p>
        <p className="font-medium text-ink" data-migration-offer>
          {m.coachplans_migration({ code: MIGRATION_CODE }, { locale: ml })}
        </p>
      </div>
    </div>
  );
}

/** Free, Club and beyond: a price for the whole club, never per member */
export function ClubPlans({ placement }: { placement: string }) {
  const ml = useMessageLocale();
  const intl = DATE_LOCALES[useLocale()];
  const vars = {
    clubAthletes: CLUB_FREE_ATHLETES,
    clubStaff: CLUB_FREE_STAFF,
    clubMax: CLUB_ATHLETES,
  };
  const write = (plan: string, variant: 'secondary' | 'light') => (
    <TrackedLink
      href={`mailto:${CONTACT_EMAIL}`}
      event="cta_clicked"
      properties={{ placement, cta: 'contact', plan }}
      className={buttonStyles({ variant, className: 'mt-8 w-full' })}
    >
      {m.clubplans_contact_cta({}, { locale: ml })}
    </TrackedLink>
  );

  return (
    <div className="grid items-stretch gap-5 lg:grid-cols-3" data-club-plans>
      <Plan
        name={m.plans_free_name({}, { locale: ml })}
        pitch={m.clubplans_free_pitch({}, { locale: ml })}
        price={formatPrice(0, 'EUR', intl)}
        suffix={m.plans_forever({}, { locale: ml })}
        features={[
          m.clubplans_free_1(vars, { locale: ml }),
          m.clubplans_free_2({}, { locale: ml }),
          m.clubplans_free_3({}, { locale: ml }),
        ]}
      >
        <TrackedLink
          href={signupUrl(`${placement}_plan_club_free`, CLUBS_SETTINGS)}
          event="cta_clicked"
          properties={{ placement, cta: 'signup', plan: 'club_free' }}
          className={buttonStyles({
            variant: 'secondary',
            className: 'mt-8 w-full',
          })}
        >
          {m.clubplans_free_cta({}, { locale: ml })}
        </TrackedLink>
      </Plan>
      <Plan
        highlight
        name="Club"
        pitch={m.clubplans_club_pitch({}, { locale: ml })}
        price={formatPrice(CLUB_YEARLY_EUR, 'EUR', intl)}
        suffix={m.plans_per_year({}, { locale: ml })}
        features={[
          m.clubplans_club_1(vars, { locale: ml }),
          m.clubplans_club_2({}, { locale: ml }),
          m.clubplans_club_3({}, { locale: ml }),
          m.clubplans_club_4({}, { locale: ml }),
        ]}
      >
        <TrackedLink
          href={signupUrl(`${placement}_plan_club`, CLUBS_SETTINGS)}
          event="cta_clicked"
          properties={{ placement, cta: 'signup', plan: 'club' }}
          className={buttonStyles({
            variant: 'light',
            className: 'mt-8 w-full',
          })}
        >
          {m.clubplans_free_cta({}, { locale: ml })}
        </TrackedLink>
        <p className="mt-3 text-center text-[0.75rem] text-white/55">
          {m.clubplans_club_note({}, { locale: ml })}
        </p>
      </Plan>
      <Plan
        name={m.clubplans_more_name({}, { locale: ml })}
        pitch={m.clubplans_more_pitch(vars, { locale: ml })}
        price={m.clubplans_more_price({}, { locale: ml })}
        suffix=""
        features={[
          m.clubplans_more_1({}, { locale: ml }),
          m.clubplans_more_2({}, { locale: ml }),
        ]}
      >
        {write('club_more', 'secondary')}
      </Plan>
    </div>
  );
}

/**
 * The plans by who is asking: athletes, coaches or clubs. `?for=coaches`
 * (or `clubs`) in the address opens that tab, for links from those pages.
 */
export function AudiencePlans({ placement }: { placement: string }) {
  const ml = useMessageLocale();
  const [audience, setAudience] = useState<Audience>('athletes');

  // Read after hydration: the page is static, the address is the visitor's
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('for');
    if (AUDIENCES.includes(asked as Audience)) setAudience(asked as Audience);
  }, []);

  const labels: Record<Audience, string> = {
    athletes: m.pricing_tab_athletes({}, { locale: ml }),
    coaches: m.pricing_tab_coaches({}, { locale: ml }),
    clubs: m.pricing_tab_clubs({}, { locale: ml }),
  };

  return (
    <div>
      <div className="flex justify-center">
        <div
          role="tablist"
          aria-label={m.pricing_tab_label({}, { locale: ml })}
          className="inline-flex items-center rounded-full border border-border bg-white p-1 shadow-[0_1px_2px_rgb(5_12_52/0.05)]"
        >
          {AUDIENCES.map((option) => (
            <button
              key={option}
              type="button"
              role="tab"
              id={`plans-tab-${option}`}
              aria-selected={audience === option}
              aria-controls={`plans-panel-${option}`}
              onClick={() => {
                setAudience(option);
                track('pricing_audience_changed', {
                  audience: option,
                  placement,
                });
              }}
              className={cn(
                'h-11 rounded-full px-5 text-[0.95rem] font-medium transition-colors',
                audience === option
                  ? 'bg-ink text-white'
                  : 'text-ink/70 hover:text-ink',
              )}
            >
              {labels[option]}
            </button>
          ))}
        </div>
      </div>
      <div
        role="tabpanel"
        id={`plans-panel-${audience}`}
        aria-labelledby={`plans-tab-${audience}`}
        className="mt-8"
      >
        {audience === 'athletes' && (
          <PricingPlans placement={placement} showCoffee={false} />
        )}
        {audience === 'coaches' && <CoachPlans placement={placement} />}
        {audience === 'clubs' && <ClubPlans placement={placement} />}
      </div>
    </div>
  );
}
