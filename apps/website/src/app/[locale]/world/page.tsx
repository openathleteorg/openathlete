import { shots } from '@/assets/screenshots';
import { worldShots } from '@/assets/world';
import {
  BreadcrumbListStructuredData,
  FAQPageStructuredData,
} from '@/components/seo/structured-data';
import { Faq } from '@/components/site/faq';
import { Container } from '@/components/site/layout-primitives';
import { Reveal, RevealGroup, RevealItem } from '@/components/site/reveal';
import { TrackedLink } from '@/components/site/tracked-link';
import { CountUp } from '@/components/world/count-up';
import { Drift } from '@/components/world/drift';
import { HeroFilm } from '@/components/world/hero-film';
import { WorldLogo } from '@/components/world/world-logo';
import '@/components/world/world-site.css';
import { initLocale } from '@/i18n/server';
import { signupUrl, supporterUrl } from '@/lib/links';
import { m } from '@/paraglide/messages';
import { DATE_LOCALES, localePath, localizedUrl } from '@/utils/locales';
import { cn } from '@/utils/shadcn';
import {
  ArrowDown,
  ArrowRight,
  Bike,
  Check,
  HeartPulse,
  Laptop,
  Mountain,
  Sunrise,
  Timer,
} from 'lucide-react';
import { Fredoka } from 'next/font/google';
import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';

import { generateMetadata as pageMetadata } from '../../metadata';
import { faqEntries } from '../pricing/page-kit';

type Props = { params: Promise<{ locale: string }> };

/** The game's display type: this page speaks with World's voice */
const fredoka = Fredoka({
  subsets: ['latin', 'latin-ext'],
  weight: ['500', '600', '700'],
  variable: '--font-fredoka',
  display: 'swap',
});

/** Sign-up lands in World itself */
const WORLD_IN_APP = '/world';

/**
 * The island in figures, from its baked roads (see the web app's
 * world-catalogue.generated.ts): update with a new bake.
 */
const ISLAND = { routes: 20, km: 406, climbM: 10_000, segments: 49 };

/** The four colours of the logo's echoes, in their order */
const TINTS = ['#6ec1fc', '#d078f7', '#ff8c5c', '#4cffa9'];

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

/** A screen of the game, set on the logo's four echoes */
function GameScreen({
  src,
  alt,
  className,
}: {
  src: StaticImageData;
  alt: string;
  className?: string;
}) {
  return (
    <figure className={cn('ws-frame ws-screen', className)}>
      <Image
        src={src}
        alt={alt}
        placeholder="blur"
        sizes="(min-width: 1024px) 720px, 92vw"
      />
    </figure>
  );
}

/** Words on one side, a screen of the game on the other */
function Step({
  number,
  tint,
  title,
  body,
  points,
  visual,
  flip,
}: {
  number: number;
  tint: string;
  title: string;
  body: string;
  points?: string[];
  visual: ReactNode;
  flip?: boolean;
}) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-16">
      <Reveal
        className={cn('lg:col-span-5', flip && 'lg:order-2 lg:col-start-8')}
      >
        <p className="ws-step" style={{ '--tint': tint } as CSSProperties}>
          {String(number).padStart(2, '0')}
        </p>
        <h3 className="ws-display mt-3 text-[clamp(1.7rem,2.6vw,2.4rem)] text-white">
          {title}
        </h3>
        <p className="ws-body mt-4">{body}</p>
        {points && (
          <ul className="mt-6 grid gap-3">
            {points.map((point) => (
              <li key={point} className="ws-check">
                <Check />
                {point}
              </li>
            ))}
          </ul>
        )}
      </Reveal>
      <Reveal
        delay={0.1}
        className={cn('lg:col-span-7', flip && 'lg:order-1 lg:col-start-1')}
      >
        {visual}
      </Reveal>
    </div>
  );
}

export default async function WorldPage({ params }: Props) {
  const locale = initLocale((await params).locale);
  const faqs = faqEntries('worldpage_faq', 6);

  const stats = [
    { value: ISLAND.routes, label: m.worldpage_stat_routes() },
    { value: ISLAND.km, label: m.worldpage_stat_km() },
    { value: ISLAND.climbM, label: m.worldpage_stat_climb() },
    { value: ISLAND.segments, label: m.worldpage_stat_segments() },
  ];

  const places = [
    {
      shot: worldShots.col,
      name: m.worldpage_tour_1_name(),
      note: m.worldpage_tour_1_note(),
    },
    {
      shot: worldShots.lavender,
      name: m.worldpage_tour_2_name(),
      note: m.worldpage_tour_2_note(),
    },
    {
      shot: worldShots.village,
      name: m.worldpage_tour_3_name(),
      note: m.worldpage_tour_3_note(),
    },
    {
      shot: worldShots.river,
      name: m.worldpage_tour_4_name(),
      note: m.worldpage_tour_4_note(),
    },
    {
      shot: worldShots.coast,
      name: m.worldpage_tour_5_name(),
      note: m.worldpage_tour_5_note(),
    },
    {
      shot: worldShots.summit,
      name: m.worldpage_tour_6_name(),
      note: m.worldpage_tour_6_note(),
    },
  ];

  const island = [
    {
      icon: <Mountain />,
      title: m.worldpage_island_1_title(),
      body: m.worldpage_island_1_body(),
    },
    {
      icon: <Timer />,
      title: m.worldpage_island_2_title(),
      body: m.worldpage_island_2_body(),
    },
    {
      icon: <Sunrise />,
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
    <div className={cn('world-site', fredoka.variable)}>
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

      {/* Hero: on the island, the film of a ride behind the words */}
      <section className="ws-hero">
        <div className="ws-hero-media">
          <Image
            src={worldShots.hero}
            alt={m.worldpage_hero_shot_alt()}
            priority
            placeholder="blur"
            sizes="100vw"
            className="ws-hero-still"
          />
          <HeroFilm
            sources={[
              { src: '/world/island.webm', type: 'video/webm' },
              { src: '/world/island.mp4', type: 'video/mp4' },
            ]}
          />
        </div>
        <div className="ws-hero-shade" />
        <Container
          size="wide"
          className="pt-[calc(var(--header-height)+3rem)] pb-36 sm:pb-44"
        >
          <WorldLogo
            className="ws-rise h-auto w-[13.5rem] sm:w-[17rem]"
            id="world-logo-hero"
          />
          <h1 className="ws-display ws-h1 mt-9 max-w-[16ch] text-white">
            <span
              className="ws-rise block"
              style={{ '--delay': '0.12s' } as CSSProperties}
            >
              {m.worldpage_hero_title_a()}
            </span>{' '}
            <span
              className="ws-rise ws-echo-text block"
              style={{ '--delay': '0.24s' } as CSSProperties}
            >
              {m.worldpage_hero_title_b()}
            </span>
          </h1>
          <p
            className="ws-lead ws-rise mt-8 max-w-[38rem] !text-white/85"
            style={{ '--delay': '0.4s' } as CSSProperties}
          >
            {m.worldpage_hero_lead()}
          </p>
          <div
            className="ws-rise mt-9 flex flex-col gap-3.5 sm:flex-row"
            style={{ '--delay': '0.52s' } as CSSProperties}
          >
            <TrackedLink
              href={signupUrl('world_hero', WORLD_IN_APP)}
              event="cta_clicked"
              properties={{ placement: 'world_hero', cta: 'signup' }}
              className="ws-btn ws-btn-go"
            >
              {m.worldpage_hero_cta()}
              <ArrowRight />
            </TrackedLink>
            <a href="#island" className="ws-btn ws-btn-ghost">
              {m.worldpage_hero_cta_how()}
              <ArrowDown />
            </a>
          </div>
          <p
            className="ws-rise mt-5 max-w-[34rem] text-[0.86rem] leading-relaxed text-white/70"
            style={{ '--delay': '0.62s' } as CSSProperties}
          >
            {m.worldpage_hero_reassure()}
          </p>
        </Container>
      </section>

      {/* The island in figures, set on the hero's last light */}
      <section className="relative z-10 -mt-24 sm:-mt-28">
        <Container size="wide">
          <RevealGroup className="ws-stats">
            {stats.map((stat) => (
              <RevealItem key={stat.label} className="ws-stat">
                <p className="ws-stat-value">
                  <CountUp value={stat.value} locale={DATE_LOCALES[locale]} />
                </p>
                <p className="mt-2.5 max-w-[17rem] text-[0.94rem] leading-snug text-[color:var(--w-mute)]">
                  {stat.label}
                </p>
              </RevealItem>
            ))}
          </RevealGroup>
        </Container>
      </section>

      {/* The island, place by place */}
      <section id="island" className="scroll-mt-24 py-24 sm:py-32">
        <Container size="wide">
          <Reveal className="max-w-[46rem]">
            <p className="ws-kicker">{m.worldpage_island_kicker()}</p>
            <h2 className="ws-display ws-h2 mt-5 text-white">
              {m.worldpage_island_title()}
            </h2>
            <p className="ws-lead mt-6">{m.worldpage_island_lead()}</p>
          </Reveal>
          <RevealGroup className="ws-tour mt-14" stagger={0.06}>
            {places.map((place, index) => (
              <RevealItem key={place.name}>
                <figure className="ws-frame ws-place size-full">
                  <Image
                    src={place.shot}
                    alt={m.worldpage_tour_alt({ place: place.name })}
                    placeholder="blur"
                    sizes={
                      index === 0
                        ? '(min-width: 1024px) 66vw, 92vw'
                        : '(min-width: 1024px) 33vw, 46vw'
                    }
                  />
                  <figcaption>
                    <div>
                      <p className="ws-place-name">{place.name}</p>
                      <p className="ws-place-note max-sm:hidden">
                        {place.note}
                      </p>
                    </div>
                  </figcaption>
                </figure>
              </RevealItem>
            ))}
          </RevealGroup>
          <RevealGroup className="mt-5 grid gap-4 lg:grid-cols-3 lg:gap-[1.1rem]">
            {island.map((item, index) => (
              <RevealItem key={item.title} className="ws-card">
                <span
                  className="ws-chip"
                  style={{ '--chip': TINTS[index] } as CSSProperties}
                >
                  {item.icon}
                </span>
                <h3 className="ws-h3 mt-5 text-white">{item.title}</h3>
                <p className="ws-body mt-2.5">{item.body}</p>
              </RevealItem>
            ))}
          </RevealGroup>
        </Container>
      </section>

      {/* Next to the training plan */}
      <section id="plan" className="scroll-mt-24 pb-24 sm:pb-32">
        <Container>
          <Reveal className="mx-auto max-w-[46rem] text-center">
            <p className="ws-kicker">{m.worldpage_plan_kicker()}</p>
            <h2 className="ws-display ws-h2 mt-5 text-white">
              {m.worldpage_plan_title()}
            </h2>
            <p className="ws-lead mt-6">{m.worldpage_plan_lead()}</p>
          </Reveal>
          <div className="mt-20 grid gap-24 sm:gap-28">
            <Step
              number={1}
              tint={TINTS[0]}
              title={m.worldpage_plan_1_title()}
              body={m.worldpage_plan_1_body()}
              points={[
                m.worldpage_plan_1_point_1(),
                m.worldpage_plan_1_point_2(),
                m.worldpage_plan_1_point_3(),
              ]}
              visual={
                <GameScreen
                  src={worldShots.session}
                  alt={m.worldpage_shot_session_alt()}
                />
              }
            />
            <Step
              number={2}
              tint={TINTS[1]}
              flip
              title={m.worldpage_plan_2_title()}
              body={m.worldpage_plan_2_body()}
              visual={
                <GameScreen
                  src={worldShots.summary}
                  alt={m.worldpage_shot_summary_alt()}
                  className="mx-auto max-w-[31rem]"
                />
              }
            />
            <Step
              number={3}
              tint={TINTS[2]}
              title={m.worldpage_plan_3_title()}
              body={m.worldpage_plan_3_body()}
              visual={
                <GameScreen
                  src={shots.coachAthleteCalendar}
                  alt={m.worldpage_shot_calendar_alt()}
                />
              }
            />
          </div>
        </Container>
      </section>

      {/* Together: a wide view of a group on the road */}
      <section className="ws-vista">
        <Drift className="ws-vista-media">
          <Image
            src={worldShots.together}
            alt={m.worldpage_shot_together_alt()}
            placeholder="blur"
            sizes="100vw"
          />
        </Drift>
        <Container size="wide" className="pt-[min(52vh,30rem)] pb-20 sm:pb-24">
          <Reveal className="max-w-[40rem]">
            <p className="ws-kicker">{m.worldpage_together_kicker()}</p>
            <h2 className="ws-display ws-h2 mt-5 text-white">
              {m.worldpage_together_title()}
            </h2>
            <p className="ws-lead mt-6 !text-white/85">
              {m.worldpage_together_body()}
            </p>
          </Reveal>
          <RevealGroup className="mt-10 grid gap-3 lg:grid-cols-3">
            {[
              m.worldpage_together_point_1(),
              m.worldpage_together_point_2(),
              m.worldpage_together_point_3(),
            ].map((point) => (
              <RevealItem
                key={point}
                className="ws-check rounded-2xl border border-white/10 bg-[rgb(11_20_64/0.72)] p-5 backdrop-blur-md"
              >
                <Check />
                {point}
              </RevealItem>
            ))}
          </RevealGroup>
        </Container>
      </section>

      {/* The rider, the Sparks */}
      <section className="py-24 sm:py-32">
        <Container>
          <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
            <Reveal className="lg:col-span-5">
              <p className="ws-kicker">{m.worldpage_yours_kicker()}</p>
              <h2 className="ws-display ws-h2 mt-5 text-white">
                {m.worldpage_yours_title()}
              </h2>
              <p className="ws-lead mt-6">{m.worldpage_yours_body()}</p>
            </Reveal>
            <Reveal delay={0.1} className="lg:col-span-7">
              <GameScreen
                src={worldShots.rider}
                alt={m.worldpage_shot_rider_alt()}
              />
            </Reveal>
          </div>
          <RevealGroup className="mt-20 grid gap-4 sm:grid-cols-3">
            {yours.map((item, index) => (
              <RevealItem key={item.title} className="ws-card">
                <p
                  className="ws-step"
                  style={{ '--tint': TINTS[index + 1] } as CSSProperties}
                >
                  {String(index + 1).padStart(2, '0')}
                </p>
                <h3 className="ws-h3 mt-3 text-white">{item.title}</h3>
                <p className="ws-body mt-2.5">{item.body}</p>
              </RevealItem>
            ))}
          </RevealGroup>
        </Container>
      </section>

      {/* The equipment */}
      <section className="pb-24 sm:pb-32">
        <Container>
          <Reveal className="max-w-[46rem]">
            <p className="ws-kicker">{m.worldpage_gear_kicker()}</p>
            <h2 className="ws-display ws-h2 mt-5 text-white">
              {m.worldpage_gear_title()}
            </h2>
            <p className="ws-lead mt-6">{m.worldpage_gear_lead()}</p>
          </Reveal>
          <RevealGroup className="mt-12 grid gap-4 sm:grid-cols-3">
            {gear.map((item, index) => (
              <RevealItem key={item.title} className="ws-card">
                <span
                  className="ws-chip"
                  style={{ '--chip': TINTS[(index + 3) % 4] } as CSSProperties}
                >
                  {item.icon}
                </span>
                <h3 className="ws-h3 mt-5 text-white">{item.title}</h3>
                <p className="ws-body mt-2.5">{item.body}</p>
              </RevealItem>
            ))}
          </RevealGroup>
        </Container>
      </section>

      {/* The price */}
      <section className="pb-24 sm:pb-32">
        <Container>
          <Reveal className="ws-price mx-auto max-w-4xl p-8 sm:p-14">
            <p className="ws-kicker">{m.worldpage_price_kicker()}</p>
            <h2 className="ws-display ws-h2 mt-5 text-white">
              {m.worldpage_price_title()}
            </h2>
            <p className="ws-lead mt-6">{m.worldpage_price_body()}</p>
            <ul className="mt-8 grid gap-3">
              {[
                m.worldpage_price_point_1(),
                m.worldpage_price_point_2(),
                m.worldpage_price_point_3(),
              ].map((point) => (
                <li key={point} className="ws-check">
                  <Check />
                  {point}
                </li>
              ))}
            </ul>
            <div className="mt-10 flex flex-col gap-3.5 sm:flex-row">
              <TrackedLink
                href={supporterUrl('world_price')}
                event="cta_clicked"
                properties={{ placement: 'world_price', cta: 'supporter' }}
                className="ws-btn ws-btn-go"
              >
                {m.worldpage_price_cta_supporter()}
                <ArrowRight />
              </TrackedLink>
              <TrackedLink
                href={signupUrl('world_price', WORLD_IN_APP)}
                event="cta_clicked"
                properties={{ placement: 'world_price', cta: 'signup' }}
                className="ws-btn ws-btn-ghost"
              >
                {m.worldpage_price_cta_free()}
              </TrackedLink>
            </div>
          </Reveal>
        </Container>
      </section>

      {/* FAQ */}
      <section className="pb-24 sm:pb-32">
        <Container size="narrow">
          <h2 className="ws-display ws-h2 mb-10 text-white">
            {m.worldpage_faq_title()}
          </h2>
          <Faq items={faqs} placement="world" tone="dark" />
        </Container>
      </section>

      {/* The way in, once more */}
      <section className="ws-vista ws-vista-last">
        <Drift className="ws-vista-media">
          <Image
            src={worldShots.dusk}
            alt=""
            placeholder="blur"
            sizes="100vw"
          />
        </Drift>
        <Container className="pt-56 pb-24 text-center sm:pb-32">
          <Reveal className="mx-auto flex max-w-3xl flex-col items-center">
            <WorldLogo className="h-auto w-[12rem]" id="world-logo-final" />
            <h2 className="ws-display ws-h1 ws-echo-text mt-8">
              {m.worldpage_final_title()}
            </h2>
            <p className="ws-lead mt-7 max-w-xl !text-white/85">
              {m.worldpage_final_body()}
            </p>
            <div className="mt-10 flex flex-col gap-3.5 sm:flex-row">
              <TrackedLink
                href={signupUrl('world_final', WORLD_IN_APP)}
                event="cta_clicked"
                properties={{ placement: 'world_final', cta: 'signup' }}
                className="ws-btn ws-btn-go"
              >
                {m.worldpage_hero_cta()}
                <ArrowRight />
              </TrackedLink>
              <Link
                href={localePath(locale, '/pricing')}
                className="ws-btn ws-btn-ghost"
              >
                {m.site_cta_pricing()}
              </Link>
            </div>
          </Reveal>
        </Container>
      </section>
    </div>
  );
}
