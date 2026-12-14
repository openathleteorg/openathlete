import { shots } from '@/assets/screenshots';
import { BreadcrumbListStructuredData } from '@/components/seo/structured-data';
import { buttonStyles } from '@/components/site/button';
import {
  Container,
  Section,
  SectionHeading,
} from '@/components/site/layout-primitives';
import { OrganisationCalculator } from '@/components/site/organisation-calculator';
import { Reveal, RevealGroup, RevealItem } from '@/components/site/reveal';
import { TrackedLink } from '@/components/site/tracked-link';
import { PhoneShot, Screenshot } from '@/components/site/visuals/screenshot';
import {
  CONTACT_EMAIL,
  FOUNDING_ORGANISATIONS,
  ORGANISATION_CALL_URL,
} from '@/config';
import { defaultOrganisationCurrency, formatPrice } from '@/content/pricing';
import { SWITCH_SOURCES } from '@/content/switch';
import { initLocale } from '@/i18n/server';
import { m } from '@/paraglide/messages';
import {
  DATE_LOCALES,
  type SupportedLocale,
  formatLongDate,
  localePath,
  localizedUrl,
} from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import {
  ArrowRight,
  CalendarCheck,
  CreditCard,
  FileDown,
  FolderInput,
  MapPin,
  Palette,
  UserCheck,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import {
  ORGANISATION_BRAND_INCLUDED_FROM,
  ORGANISATION_COMMITMENT_MONTHS,
  ORGANISATION_EXTRAS,
  ORGANISATION_FLEXIBLE_MARKUP,
  ORGANISATION_PILOT,
  ORGANISATION_TIERS,
  organisationCosts,
} from '@openathlete/shared';

import { generateMetadata as pageMetadata } from '../../metadata';
import { SustainabilitySection } from '../pricing/organisation';

type Props = { params: Promise<{ locale: string }> };

/** The tier of the worked example: the largest that pays for its brand */
const EXAMPLE_TIER = ORGANISATION_TIERS[1];

/** The page's prices, in the currency of its language */
function priceVars(locale: SupportedLocale) {
  const currency = defaultOrganisationCurrency(locale);
  const money = (cents: number) =>
    formatPrice(
      cents / 100,
      currency === 'eur' ? 'EUR' : 'USD',
      DATE_LOCALES[locale],
    );
  const first = ORGANISATION_TIERS[0];
  return {
    currency,
    money,
    fromTier: money(first.prices[currency].monthly),
    fromAthletes: first.maxAthletes,
    days: ORGANISATION_PILOT.days,
  };
}

// eslint-disable-next-line react-refresh/only-export-components
export async function generateMetadata({ params }: Props) {
  const locale = initLocale((await params).locale);
  const { fromTier, fromAthletes, days } = priceVars(locale);
  return pageMetadata({
    locale,
    path: '/organisations',
    title: m.orgpage_seo_title(),
    description: m.orgpage_seo_description({
      tier: fromTier,
      athletes: fromAthletes,
      days,
    }),
  });
}

function CallLink({
  placement,
  variant,
  className,
}: {
  placement: string;
  variant: 'light' | 'primary';
  className?: string;
}) {
  return (
    <TrackedLink
      href={
        ORGANISATION_CALL_URL ||
        `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(m.orgpage_call_subject())}`
      }
      event="cta_clicked"
      properties={{ placement, cta: 'pilot' }}
      className={buttonStyles({ variant, size: 'lg', className })}
    >
      {m.orgpage_pilot_cta({ days: ORGANISATION_PILOT.days })}
      <ArrowRight />
    </TrackedLink>
  );
}

/**
 * For the manager of a coaching business. Each capability says whether it
 * runs today, is planned during the setup or is quoted: the page promises
 * nothing the code does not do, and every price comes from libs/shared.
 */
export default async function OrganisationsPage({ params }: Props) {
  const locale = initLocale((await params).locale);
  const { currency, money, fromTier, fromAthletes, days } = priceVars(locale);
  const example = organisationCosts(EXAMPLE_TIER, {
    billing: 'monthly',
    currency,
    brand: true,
  });
  const brandSetup = money(ORGANISATION_EXTRAS.brandSetup[currency]);
  const brandMonthly = money(ORGANISATION_EXTRAS.brandMonthly[currency]);
  const months = ORGANISATION_COMMITMENT_MONTHS;
  const foundingOpen =
    new Date() <= new Date(`${FOUNDING_ORGANISATIONS.closesOn}T23:59:59Z`);

  const status = {
    today: m.orgpage_status_today(),
    setup: m.orgpage_status_setup(),
    quote: m.orgpage_status_quote(),
  };
  const gets: {
    icon: ReactNode;
    title: string;
    body: string;
    status: keyof typeof status;
    extra?: ReactNode;
  }[] = [
    {
      icon: <CalendarCheck />,
      title: m.orgpage_get_daily_title(),
      body: m.orgpage_get_daily_body(),
      status: 'today',
    },
    {
      icon: <Users />,
      title: m.orgpage_get_staff_title(),
      body: m.orgpage_get_staff_body(),
      status: 'today',
    },
    {
      icon: <FolderInput />,
      title: m.orgpage_get_import_title(),
      body: m.orgpage_get_import_body(),
      status: 'today',
      extra: (
        <p className="mt-3 text-[0.85rem] text-muted-foreground">
          {m.orgpage_get_import_links()}{' '}
          {SWITCH_SOURCES.map((source, index) => (
            <span key={source.slug}>
              <Link
                href={localePath(locale, `/switch/${source.slug}`)}
                className="font-medium text-ink underline underline-offset-2 hover:no-underline"
              >
                {source.name}
              </Link>
              {index < SWITCH_SOURCES.length - 1 ? ', ' : ''}
            </span>
          ))}
        </p>
      ),
    },
    {
      icon: <UserCheck />,
      title: m.orgpage_get_team_title(),
      body: m.orgpage_get_team_body(),
      status: 'today',
    },
    {
      icon: <FileDown />,
      title: m.orgpage_get_export_title(),
      body: m.orgpage_get_export_body(),
      status: 'today',
    },
    {
      icon: <MapPin />,
      title: m.orgpage_get_europe_title(),
      body: m.orgpage_get_europe_body(),
      status: 'today',
    },
    {
      icon: <Palette />,
      title: m.orgpage_get_brand_title(),
      body: m.orgpage_get_brand_body(),
      status: 'setup',
    },
    {
      icon: <CreditCard />,
      title: m.orgpage_get_billing_title(),
      body: m.orgpage_get_billing_body(),
      status: 'quote',
    },
  ];

  const prices = [
    {
      title: m.orgpage_price_tier_title(),
      price: m.orgpage_price_tier({ price: fromTier }),
      body: m.orgpage_price_tier_body({
        months,
        markup: new Intl.NumberFormat(DATE_LOCALES[locale], {
          style: 'percent',
        }).format(ORGANISATION_FLEXIBLE_MARKUP - 1),
      }),
    },
    {
      title: m.orgpage_price_pilot_title({ days }),
      price: m.orgpage_price_pilot(),
      body: m.orgpage_price_pilot_body({ coaches: ORGANISATION_PILOT.coaches }),
    },
    {
      title: m.orgpage_price_start_title(),
      price: m.orgpage_price_start(),
      body: m.orgpage_price_start_body({ months }),
    },
    {
      title: m.orgpage_price_brand_title(),
      price: m.orgpage_price_brand({
        setup: brandSetup,
        monthly: brandMonthly,
      }),
      body: m.orgpage_price_brand_body({
        athletes: ORGANISATION_BRAND_INCLUDED_FROM,
      }),
    },
    {
      title: m.orgpage_price_custom_title(),
      price: m.orgpage_price_custom({
        price: money(ORGANISATION_EXTRAS.customWorkFrom[currency]),
      }),
      body: m.orgpage_price_custom_body(),
    },
  ];

  return (
    <>
      <BreadcrumbListStructuredData
        items={[
          { name: 'OpenAthlete', url: localizedUrl(locale) },
          {
            name: m.orgpage_breadcrumb(),
            url: localizedUrl(locale, '/organisations'),
          },
        ]}
      />

      <section className="pt-3 sm:pt-5">
        <Container size="wide" className="px-3 sm:px-5">
          <div className="ink-band relative overflow-hidden rounded-[2rem] px-5 pt-16 pb-16 sm:px-12 sm:pt-24 sm:pb-24 lg:px-16">
            <div className="dot-grid absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
            <div className="relative max-w-3xl">
              <p className="kicker text-sky">{m.orgpage_hero_kicker()}</p>
              <h1 className="display-1 mt-5 text-white">
                {m.orgpage_hero_title()}
              </h1>
              <p className="lead mt-6 text-white/75">{m.orgpage_hero_lead()}</p>
              <CallLink
                placement="organisations_hero"
                variant="light"
                className="mt-9 w-full sm:w-auto"
              />
              <p className="mt-4 text-[0.92rem] font-medium text-white/80">
                {m.orgpage_hero_reassure({
                  tier: fromTier,
                  athletes: fromAthletes,
                  days,
                })}
              </p>
              <p className="mt-3 text-[0.85rem] leading-relaxed text-white/60">
                {m.orgpage_hero_versus()}
              </p>
            </div>
          </div>
        </Container>
      </section>

      <Section>
        <Container>
          <SectionHeading
            kicker={m.orgpage_get_kicker()}
            title={m.orgpage_get_title()}
            lead={m.orgpage_get_lead()}
          />
          <RevealGroup className="mt-12 grid gap-4 md:grid-cols-2">
            {gets.map((item) => (
              <RevealItem
                key={item.title}
                className="rounded-3xl border border-border bg-white p-6"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-sky/20 text-sky-strong [&_svg]:size-5">
                    {item.icon}
                  </span>
                  <span
                    className={cn(
                      'rounded-full px-3 py-1 text-[0.75rem] font-medium',
                      item.status === 'today'
                        ? 'bg-mint/30 text-mint-strong'
                        : 'bg-secondary text-muted-foreground',
                    )}
                  >
                    {status[item.status]}
                  </span>
                </div>
                <h3 className="mt-4 font-semibold">{item.title}</h3>
                <p className="mt-2 text-[0.92rem] leading-relaxed text-muted-foreground">
                  {item.body}
                </p>
                {item.extra}
              </RevealItem>
            ))}
          </RevealGroup>
        </Container>
      </Section>

      <Section tone="paper">
        <Container>
          <SectionHeading title={m.orgpage_shots_title()} />
          <div className="mt-12 grid items-end gap-8 lg:grid-cols-[1fr_1fr_auto]">
            <Reveal>
              <Screenshot
                src={shots.coachAthleteCalendar}
                alt={m.orgpage_shot_calendar()}
                sizes="(min-width: 1024px) 480px, 100vw"
              />
              <p className="mt-3 text-[0.85rem] text-muted-foreground">
                {m.orgpage_shot_calendar()}
              </p>
            </Reveal>
            <Reveal delay={0.1}>
              <Screenshot
                src={shots.workoutEditor}
                alt={m.orgpage_shot_builder()}
                sizes="(min-width: 1024px) 480px, 100vw"
              />
              <p className="mt-3 text-[0.85rem] text-muted-foreground">
                {m.orgpage_shot_builder()}
              </p>
            </Reveal>
            <Reveal delay={0.2} className="mx-auto w-48 lg:w-44">
              <PhoneShot
                src={shots.mobileCalendar}
                alt={m.orgpage_shot_mobile()}
                sizes="200px"
              />
              <p className="mt-3 text-[0.85rem] text-muted-foreground">
                {m.orgpage_shot_mobile()}
              </p>
            </Reveal>
          </div>
          <div className="mt-12 rounded-3xl border border-border bg-white p-6 sm:p-8">
            <h2 className="font-semibold">{m.orgpage_who_title()}</h2>
            <p className="mt-2 max-w-3xl leading-relaxed text-muted-foreground">
              {m.orgpage_who_body()}
            </p>
          </div>
        </Container>
      </Section>

      <Section id="prices">
        <Container>
          <SectionHeading
            kicker={m.orgpage_price_kicker()}
            title={m.orgpage_price_title()}
            lead={m.orgpage_price_lead()}
          />
          <RevealGroup className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {prices.map((item) => (
              <RevealItem
                key={item.title}
                className="rounded-3xl border border-border bg-white p-6"
              >
                <h3 className="text-sm font-medium text-muted-foreground">
                  {item.title}
                </h3>
                <p className="mt-2 text-2xl font-semibold tracking-[-0.02em]">
                  {item.price}
                </p>
                <p className="mt-3 text-[0.92rem] leading-relaxed text-muted-foreground">
                  {item.body}
                </p>
              </RevealItem>
            ))}
          </RevealGroup>
          <p className="mt-6 rounded-2xl border border-mint-strong/40 bg-white p-5 font-medium">
            {m.orgpage_price_example({
              athletes: EXAMPLE_TIER.maxAthletes,
              tier: money(example.tierMonthly),
              brand: money(example.brandMonthly),
              total: money(example.tierMonthly + example.brandMonthly),
              setup: money(example.brandSetup),
            })}
          </p>
          <div className="mt-16">
            <SectionHeading
              size="side"
              title={m.orgpage_calc_title()}
              lead={m.orgpage_calc_lead()}
            />
            <Reveal className="mt-8">
              <OrganisationCalculator placement="organisations" />
            </Reveal>
          </div>
        </Container>
      </Section>

      {foundingOpen && (
        <Section tone="paper" id="founding">
          <Container size="narrow">
            <div className="rounded-[2rem] border border-border bg-white p-8 sm:p-12">
              <p className="kicker text-muted-foreground">
                {m.orgpage_founding_kicker()}
              </p>
              <h2 className="display-2 mt-4">
                {m.orgpage_founding_title({
                  places: FOUNDING_ORGANISATIONS.places,
                })}
              </h2>
              <p className="lead mt-5">
                {m.orgpage_founding_body({
                  months: FOUNDING_ORGANISATIONS.frozenMonths,
                  discount: `${FOUNDING_ORGANISATIONS.tierDiscountPercent}%`,
                })}
              </p>
              <p className="mt-4 text-[0.92rem] text-muted-foreground">
                {m.orgpage_founding_closes({
                  date: formatLongDate(FOUNDING_ORGANISATIONS.closesOn, locale),
                  places: FOUNDING_ORGANISATIONS.places,
                })}
              </p>
              <CallLink
                placement="organisations_founding"
                variant="primary"
                className="mt-8 w-full sm:w-auto"
              />
            </div>
          </Container>
        </Section>
      )}

      <SustainabilitySection />
    </>
  );
}
