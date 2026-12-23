import { shots } from '@/assets/screenshots';
import { ArrowLink } from '@/components/features/kit';
import {
  BreadcrumbListStructuredData,
  FAQPageStructuredData,
  SoftwareApplicationStructuredData,
} from '@/components/seo/structured-data';
import { buttonStyles } from '@/components/site/button';
import { CostCalculator } from '@/components/site/cost-calculator';
import { CtaBand } from '@/components/site/cta-band';
import { Faq } from '@/components/site/faq';
import {
  Container,
  Section,
  SectionHeading,
} from '@/components/site/layout-primitives';
import { Reveal, RevealGroup, RevealItem } from '@/components/site/reveal';
import { TrackedLink } from '@/components/site/tracked-link';
import { Screenshot } from '@/components/site/visuals/screenshot';
import { COACH_SPORTS, findCoachSport } from '@/content/coach-sports';
import { initLocale } from '@/i18n/server';
import { resolveLearnLink } from '@/lib/learn';
import { coachSignupUrl } from '@/lib/links';
import { supporterPriceVars } from '@/lib/supporter-prices';
import { m } from '@/paraglide/messages';
import { localePath, localizedUrl } from '@/utils/locales';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { generateMetadata as pageMetadata } from '../../../metadata';
import { faqEntries, msg } from '../../pricing/page-kit';
import { WatchMatrix } from '../visuals';

type Props = { params: Promise<{ locale: string; sport: string }> };

/* eslint-disable react-refresh/only-export-components */
// The locale layout generates each language; this adds the sports
export function generateStaticParams() {
  return COACH_SPORTS.map(({ slug }) => ({ sport: slug }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: Props) {
  const { locale: rawLocale, sport: slug } = await params;
  const locale = initLocale(rawLocale);
  const sport = findCoachSport(slug);
  if (!sport) notFound();
  return pageMetadata({
    locale,
    path: `/coaches/${sport.slug}`,
    title: msg(`coachsport_${sport.prefix}_seo_title`),
    description: msg(
      `coachsport_${sport.prefix}_seo_description`,
      supporterPriceVars(locale),
    ),
  });
}
/* eslint-enable react-refresh/only-export-components */

/** /coaches for one sport: what its coaches plan, send and follow. */
export default async function CoachSportPage({ params }: Props) {
  const { locale: rawLocale, sport: slug } = await params;
  const locale = initLocale(rawLocale);
  const sport = findCoachSport(slug);
  if (!sport) notFound();

  const prices = supporterPriceVars(locale);
  const key = `coachsport_${sport.prefix}`;
  const placement = `coaches_${sport.prefix}`;
  const faqs = faqEntries(`${key}_faq`, 3, prices);
  const cards = [1, 2, 3, 4].map((index) => ({
    title: msg(`${key}_card_${index}_title`),
    body: msg(`${key}_card_${index}_body`),
  }));

  return (
    <>
      <SoftwareApplicationStructuredData
        locale={locale}
        description={msg(`${key}_seo_description`, prices)}
      />
      <BreadcrumbListStructuredData
        items={[
          { name: 'OpenAthlete', url: localizedUrl(locale) },
          {
            name: m.coachespage_breadcrumb(),
            url: localizedUrl(locale, '/coaches'),
          },
          {
            name: msg(`${key}_name`),
            url: localizedUrl(locale, `/coaches/${sport.slug}`),
          },
        ]}
      />
      <FAQPageStructuredData faqs={faqs} />

      <section className="relative overflow-hidden pt-10 pb-16 sm:pt-16 sm:pb-24">
        <div
          aria-hidden
          className="dot-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_70%_60%_at_80%_0%,black,transparent)]"
        />
        <Container className="relative">
          <div className="max-w-4xl">
            <Link
              href={localePath(locale, '/coaches')}
              className="kicker text-orchid-strong hover:underline"
            >
              {m.coachespage_hero_kicker()}
            </Link>
            <h1 className="display-1 mt-5">{msg(`${key}_h1`)}</h1>
            <p className="lead mt-6 max-w-2xl">{msg(`${key}_lead`)}</p>
            <p className="mt-4 max-w-2xl text-muted-foreground">
              {m.coachespage_hero_lead(prices)}
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <TrackedLink
                href={coachSignupUrl(`${placement}_hero`)}
                event="cta_clicked"
                properties={{ placement: `${placement}_hero`, cta: 'signup' }}
                className={buttonStyles({
                  size: 'lg',
                  className: 'w-full sm:w-auto',
                })}
              >
                {m.coachespage_hero_cta()}
                <ArrowRight className="transition-transform group-hover/btn:translate-x-0.5" />
              </TrackedLink>
              <Link
                href={localePath(locale, '/coaches')}
                className={buttonStyles({
                  variant: 'secondary',
                  size: 'lg',
                  className: 'w-full sm:w-auto',
                })}
              >
                {m.coachsport_all_tools()}
              </Link>
            </div>
          </div>
        </Container>
      </section>

      <Section tone="paper">
        <Container>
          <RevealGroup className="grid gap-4 sm:grid-cols-2">
            {cards.map((card) => (
              <RevealItem
                key={card.title}
                className="rounded-3xl border border-border bg-white p-7"
              >
                <h2 className="text-lg font-semibold">{card.title}</h2>
                <p className="mt-2 text-[0.95rem] leading-relaxed text-muted-foreground">
                  {card.body}
                </p>
              </RevealItem>
            ))}
          </RevealGroup>
          <Reveal className="mt-10">
            <Screenshot
              src={shots.coachDashboard}
              alt={m.coachespage_hero_shot_alt()}
              sizes="(min-width: 1200px) 1150px, 100vw"
            />
          </Reveal>
        </Container>
      </Section>

      <Section>
        <Container>
          <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-5">
              <SectionHeading
                size="side"
                kicker={m.coachespage_watch_kicker()}
                title={m.coachespage_watch_title()}
                lead={msg(`${key}_watch`)}
              />
              <ArrowLink href={localePath(locale, '/connect')} className="mt-7">
                {m.features_hub_sync_link()}
              </ArrowLink>
            </div>
            <Reveal delay={0.1} className="min-w-0 lg:col-span-7">
              <WatchMatrix />
              <p className="mt-4 text-[0.82rem] leading-relaxed text-muted-foreground">
                {m.coachespage_watch_note()}
              </p>
            </Reveal>
          </div>
        </Container>
      </Section>

      <Section tone="paper">
        <Container>
          <div className="grid items-start gap-12 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <SectionHeading
                size="side"
                kicker={m.coachespage_price_kicker()}
                title={m.coachespage_price_title(prices)}
                lead={m.coachespage_price_lead(prices)}
              />
              <ArrowLink
                href={localePath(locale, '/compare/coach-pricing')}
                className="mt-7"
              >
                {m.coachprice_link()}
              </ArrowLink>
            </div>
            <Reveal delay={0.1} className="lg:col-span-7">
              <CostCalculator placement={placement} />
            </Reveal>
          </div>
        </Container>
      </Section>

      <Section>
        <Container size="narrow">
          <h2 className="display-2 mb-10">{m.coachespage_faq_title()}</h2>
          <Faq items={faqs} placement={placement} />

          <h2 className="mt-16 text-[1.15rem] font-semibold">
            {m.tools_links_title()}
          </h2>
          <ul className="mt-4 space-y-2.5">
            {sport.links
              .map((href) => resolveLearnLink(href, locale))
              .map((link) => (
                <li key={link.href}>
                  <ArrowLink href={localePath(locale, link.href)}>
                    {link.label}
                  </ArrowLink>
                </li>
              ))}
          </ul>

          <p className="mt-12 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-6 text-[0.95rem]">
            <span className="text-muted-foreground">
              {m.coachsport_others()}
            </span>
            {COACH_SPORTS.filter((other) => other !== sport).map((other) => (
              <ArrowLink
                key={other.slug}
                href={localePath(locale, `/coaches/${other.slug}`)}
              >
                {msg(`coachsport_${other.prefix}_name`)}
              </ArrowLink>
            ))}
          </p>
        </Container>
      </Section>

      <CtaBand
        locale={locale}
        placement={`${placement}_final`}
        title={m.coachespage_final_title()}
        body={m.coachespage_final_body(prices)}
      />
    </>
  );
}
