import { shots } from '@/assets/screenshots';
import { worldShots } from '@/assets/world';
import { SplitRow } from '@/components/features/kit';
import {
  BreadcrumbListStructuredData,
  FAQPageStructuredData,
} from '@/components/seo/structured-data';
import { buttonStyles } from '@/components/site/button';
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
import { initLocale } from '@/i18n/server';
import { signupUrl, supporterUrl } from '@/lib/links';
import { m } from '@/paraglide/messages';
import { DATE_LOCALES, localizedUrl } from '@/utils/locales';
import {
  ArrowDown,
  ArrowRight,
  Bike,
  HeartPulse,
  Laptop,
  Mountain,
  Sunrise,
  Timer,
} from 'lucide-react';
import Image, { type StaticImageData } from 'next/image';

import { generateMetadata as pageMetadata } from '../../metadata';
import { CheckList, faqEntries } from '../pricing/page-kit';

type Props = { params: Promise<{ locale: string }> };

/** Sign-up lands in World itself */
const WORLD_IN_APP = '/world';

/**
 * The island in figures, from its baked roads (see the web app's
 * world-catalogue.generated.ts): update with a new bake.
 */
const ISLAND = { routes: 20, km: 406, climbM: 10_000, segments: 49 };

// eslint-disable-next-line react-refresh/only-export-components
export async function generateMetadata({ params }: Props) {
  const locale = initLocale((await params).locale);
  return pageMetadata({
    locale,
    path: '/world',
    title: m.worldpage_seo_title(),
    description: m.worldpage_seo_description(),
  });
}

/** A capture of World: the game's own picture, no browser around it */
function WorldShot({
  src,
  alt,
  className,
  sizes = '(min-width: 1024px) 640px, 92vw',
}: {
  src: StaticImageData;
  alt: string;
  className?: string;
  sizes?: string;
}) {
  return (
    <Screenshot
      src={src}
      alt={alt}
      chrome={false}
      sizes={sizes}
      className={className}
    />
  );
}

export default async function WorldPage({ params }: Props) {
  const locale = initLocale((await params).locale);
  const number = new Intl.NumberFormat(DATE_LOCALES[locale]);
  const faqs = faqEntries('worldpage_faq', 6);

  const stats = [
    { value: number.format(ISLAND.routes), label: m.worldpage_stat_routes() },
    { value: number.format(ISLAND.km), label: m.worldpage_stat_km() },
    { value: number.format(ISLAND.climbM), label: m.worldpage_stat_climb() },
    {
      value: number.format(ISLAND.segments),
      label: m.worldpage_stat_segments(),
    },
  ];

  const island = [
    {
      icon: <Mountain />,
      shot: worldShots.climb,
      alt: m.worldpage_shot_climb_alt(),
      title: m.worldpage_island_1_title(),
      body: m.worldpage_island_1_body(),
    },
    {
      icon: <Timer />,
      shot: worldShots.sprint,
      alt: m.worldpage_shot_sprint_alt(),
      title: m.worldpage_island_2_title(),
      body: m.worldpage_island_2_body(),
    },
    {
      icon: <Sunrise />,
      shot: worldShots.routes,
      alt: m.worldpage_shot_routes_alt(),
      title: m.worldpage_island_3_title(),
      body: m.worldpage_island_3_body(),
    },
  ];

  const yours = [
    {
      title: m.worldpage_yours_1_title(),
      body: m.worldpage_yours_1_body(),
    },
    {
      title: m.worldpage_yours_2_title(),
      body: m.worldpage_yours_2_body(),
    },
    {
      title: m.worldpage_yours_3_title(),
      body: m.worldpage_yours_3_body(),
    },
  ];

  const gear = [
    {
      icon: <Bike />,
      title: m.worldpage_gear_1_title(),
      body: m.worldpage_gear_1_body(),
    },
    {
      icon: <HeartPulse />,
      title: m.worldpage_gear_2_title(),
      body: m.worldpage_gear_2_body(),
    },
    {
      icon: <Laptop />,
      title: m.worldpage_gear_3_title(),
      body: m.worldpage_gear_3_body(),
    },
  ];

  return (
    <>
      <BreadcrumbListStructuredData
        items={[
          { name: 'OpenAthlete', url: localizedUrl(locale) },
          {
            name: m.worldpage_breadcrumb(),
            url: localizedUrl(locale, '/world'),
          },
        ]}
      />
      <FAQPageStructuredData faqs={faqs} />

      {/* Hero, on the island */}
      <section className="pt-3 sm:pt-5">
        <Container size="wide" className="px-3 sm:px-5">
          <div className="relative overflow-hidden rounded-[2rem] bg-ink px-5 pt-16 pb-16 sm:px-12 sm:pt-28 sm:pb-32 lg:px-16">
            {/* The rider is at the picture's centre: the picture is set to
                the right on wide screens, so the text never covers him */}
            <Image
              src={worldShots.hero}
              alt={m.worldpage_hero_shot_alt()}
              priority
              placeholder="blur"
              sizes="100vw"
              className="absolute inset-y-0 right-0 h-full w-full object-cover lg:w-[74%]"
            />
            <div className="absolute inset-0 bg-ink/70 lg:bg-transparent lg:bg-gradient-to-r lg:from-ink lg:from-[30%] lg:via-ink/55 lg:via-[52%] lg:to-transparent lg:to-[72%]" />
            <div className="relative max-w-xl">
              <p className="kicker text-sky">{m.worldpage_hero_kicker()}</p>
              <h1 className="display-1 mt-5 text-white">
                {m.worldpage_hero_title()}
              </h1>
              <p className="lead mt-6 text-white/80">
                {m.worldpage_hero_lead()}
              </p>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                <TrackedLink
                  href={signupUrl('world_hero', WORLD_IN_APP)}
                  event="cta_clicked"
                  properties={{ placement: 'world_hero', cta: 'signup' }}
                  className={buttonStyles({
                    variant: 'light',
                    size: 'lg',
                    className: 'w-full sm:w-auto',
                  })}
                >
                  {m.worldpage_hero_cta()}
                  <ArrowRight />
                </TrackedLink>
                <a
                  href="#plan"
                  className={buttonStyles({
                    variant: 'outlineLight',
                    size: 'lg',
                    className: 'w-full sm:w-auto',
                  })}
                >
                  {m.worldpage_hero_cta_how()}
                  <ArrowDown />
                </a>
              </div>
              <p className="mt-4 text-[0.85rem] text-white/65">
                {m.worldpage_hero_reassure()}
              </p>
            </div>
          </div>
        </Container>
      </section>

      {/* The island in figures */}
      <section className="py-14 sm:py-20">
        <Container>
          <RevealGroup className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
            {stats.map((stat) => (
              <RevealItem key={stat.label}>
                <p className="display-2 tabular-nums">{stat.value}</p>
                <p className="mt-2 max-w-[16rem] text-[0.94rem] leading-snug text-muted-foreground">
                  {stat.label}
                </p>
              </RevealItem>
            ))}
          </RevealGroup>
        </Container>
      </section>

      {/* Next to the training plan */}
      <Section tone="paper" id="plan" className="scroll-mt-20">
        <Container>
          <SectionHeading
            kicker={m.worldpage_plan_kicker()}
            title={m.worldpage_plan_title()}
            lead={m.worldpage_plan_lead()}
            align="center"
          />
          <div className="mt-16 grid gap-24">
            <SplitRow
              as="h3"
              title={m.worldpage_plan_1_title()}
              body={m.worldpage_plan_1_body()}
              points={[
                m.worldpage_plan_1_point_1(),
                m.worldpage_plan_1_point_2(),
                m.worldpage_plan_1_point_3(),
              ]}
              visual={
                <WorldShot
                  src={worldShots.session}
                  alt={m.worldpage_shot_session_alt()}
                />
              }
            />
            <SplitRow
              as="h3"
              flip
              title={m.worldpage_plan_2_title()}
              body={m.worldpage_plan_2_body()}
              visual={
                <WorldShot
                  src={worldShots.summary}
                  alt={m.worldpage_shot_summary_alt()}
                />
              }
            />
            <SplitRow
              as="h3"
              title={m.worldpage_plan_3_title()}
              body={m.worldpage_plan_3_body()}
              visual={
                <Screenshot
                  src={shots.coachAthleteCalendar}
                  alt={m.worldpage_shot_calendar_alt()}
                  sizes="(min-width: 1024px) 640px, 92vw"
                />
              }
            />
          </div>
        </Container>
      </Section>

      {/* The island */}
      <Section tone="ink">
        <Container>
          <SectionHeading
            tone="light"
            kicker={m.worldpage_island_kicker()}
            title={
              <span className="text-white">{m.worldpage_island_title()}</span>
            }
            lead={
              <span className="text-white/70">{m.worldpage_island_lead()}</span>
            }
          />
          <RevealGroup className="mt-14 grid gap-5 lg:grid-cols-3">
            {island.map((item) => (
              <RevealItem
                key={item.title}
                className="overflow-hidden rounded-3xl bg-white/[0.06] ring-1 ring-white/10"
              >
                <Image
                  src={item.shot}
                  alt={item.alt}
                  placeholder="blur"
                  sizes="(min-width: 1024px) 400px, 92vw"
                  className="block aspect-[16/10] w-full object-cover"
                />
                <div className="p-7 [&_svg]:size-5 [&_svg]:text-sky">
                  {item.icon}
                  <h3 className="mt-4 font-semibold text-white">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-[0.94rem] leading-relaxed text-white/70">
                    {item.body}
                  </p>
                </div>
              </RevealItem>
            ))}
          </RevealGroup>
        </Container>
      </Section>

      {/* Together */}
      <Section>
        <Container>
          <SplitRow
            kicker={m.worldpage_together_kicker()}
            title={m.worldpage_together_title()}
            body={m.worldpage_together_body()}
            points={[
              m.worldpage_together_point_1(),
              m.worldpage_together_point_2(),
              m.worldpage_together_point_3(),
            ]}
            visual={
              <WorldShot
                src={worldShots.together}
                alt={m.worldpage_shot_together_alt()}
              />
            }
          />
        </Container>
      </Section>

      {/* The rider, the Sparks */}
      <Section tone="paper">
        <Container>
          <SplitRow
            flip
            kicker={m.worldpage_yours_kicker()}
            title={m.worldpage_yours_title()}
            body={m.worldpage_yours_body()}
            visual={
              <WorldShot
                src={worldShots.rider}
                alt={m.worldpage_shot_rider_alt()}
              />
            }
          />
          <RevealGroup className="mt-16 grid gap-px overflow-hidden rounded-3xl border border-border bg-border sm:grid-cols-3">
            {yours.map((item) => (
              <RevealItem key={item.title} className="bg-white p-7">
                <h3 className="font-semibold">{item.title}</h3>
                <p className="mt-2 text-[0.94rem] leading-relaxed text-muted-foreground">
                  {item.body}
                </p>
              </RevealItem>
            ))}
          </RevealGroup>
        </Container>
      </Section>

      {/* The equipment */}
      <Section>
        <Container>
          <SectionHeading
            kicker={m.worldpage_gear_kicker()}
            title={m.worldpage_gear_title()}
            lead={m.worldpage_gear_lead()}
          />
          <RevealGroup className="mt-12 grid gap-px overflow-hidden rounded-3xl border border-border bg-border sm:grid-cols-3">
            {gear.map((item) => (
              <RevealItem
                key={item.title}
                className="bg-white p-7 [&_svg]:size-5 [&_svg]:text-sky-strong"
              >
                {item.icon}
                <h3 className="mt-4 font-semibold">{item.title}</h3>
                <p className="mt-2 text-[0.94rem] leading-relaxed text-muted-foreground">
                  {item.body}
                </p>
              </RevealItem>
            ))}
          </RevealGroup>
        </Container>
      </Section>

      {/* The price */}
      <Section tone="paper">
        <Container>
          <Reveal className="relative mx-auto max-w-3xl overflow-hidden rounded-3xl bg-ink p-7 text-white shadow-[0_40px_80px_-30px_rgb(5_12_52/0.7)] sm:p-10">
            <div className="brand-gradient absolute inset-x-0 top-0 h-1" />
            <div
              aria-hidden
              className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-sky/25 blur-3xl"
            />
            <p className="kicker relative text-ink-soft">
              {m.worldpage_price_kicker()}
            </p>
            <h2 className="display-2-side relative mt-4 text-white">
              {m.worldpage_price_title()}
            </h2>
            <p className="relative mt-4 leading-relaxed text-white/70">
              {m.worldpage_price_body()}
            </p>
            <CheckList
              tone="light"
              className="relative mt-7"
              items={[
                m.worldpage_price_point_1(),
                m.worldpage_price_point_2(),
                m.worldpage_price_point_3(),
              ]}
            />
            <div className="relative mt-8 flex flex-col gap-3 sm:flex-row">
              <TrackedLink
                href={supporterUrl('world_price')}
                event="cta_clicked"
                properties={{ placement: 'world_price', cta: 'supporter' }}
                className={buttonStyles({ variant: 'light', size: 'lg' })}
              >
                {m.worldpage_price_cta_supporter()}
                <ArrowRight />
              </TrackedLink>
              <TrackedLink
                href={signupUrl('world_price', WORLD_IN_APP)}
                event="cta_clicked"
                properties={{ placement: 'world_price', cta: 'signup' }}
                className={buttonStyles({
                  variant: 'outlineLight',
                  size: 'lg',
                })}
              >
                {m.worldpage_price_cta_free()}
              </TrackedLink>
            </div>
          </Reveal>
        </Container>
      </Section>

      {/* FAQ */}
      <Section>
        <Container size="narrow">
          <h2 className="display-2 mb-10">{m.worldpage_faq_title()}</h2>
          <Faq items={faqs} placement="world" />
        </Container>
      </Section>

      <div className="pt-10">
        <CtaBand
          locale={locale}
          placement="world_final"
          returnTo={WORLD_IN_APP}
          title={m.worldpage_final_title()}
          body={m.worldpage_final_body()}
        />
      </div>
    </>
  );
}
