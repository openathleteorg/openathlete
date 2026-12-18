import { proseStyles } from '@/components/blog/prose';
import { Container } from '@/components/site/layout-primitives';
import { APP_URL, DOCS_URL, SITE_URL } from '@/config';
import { initLocale } from '@/i18n/server';
import { PARTIAL_LOCALES } from '@/lib/site-routes';
import { type SupportedLocale } from '@/utils/locales';
import { cn } from '@/utils/shadcn';

import { SPORT_TYPE } from '@openathlete/shared';

import { generateMetadata as pageMetadata } from '../../metadata';

type Props = { params: Promise<{ locale: string }> };

/** Written in English and French; the other languages show the English */
const ADD_A_RACE_LOCALES = PARTIAL_LOCALES['/add-a-race'];
type Lang = 'en' | 'fr';
const langOf = (locale: SupportedLocale): Lang =>
  locale === 'fr' ? 'fr' : 'en';

const ROUTE = `${APP_URL}/add-competition`;

const FULL_EXAMPLE =
  `${ROUTE}?name=Trail%20du%20Lac&date=2027-05-02&time=07%3A30` +
  '&sport=TRAIL_RUNNING&distance=42000&elevation=2500&location=Annecy' +
  '&link=Website%7Chttps%3A%2F%2Fexample.com%2Ftrail-du-lac' +
  '&link=Registration%7Chttps%3A%2F%2Fexample.com%2Ftrail-du-lac%2Fregister' +
  '&source=example&ref=trail-du-lac-2027&utm_source=example';
const MINIMAL_EXAMPLE = `${ROUTE}?name=City%2010K&date=2027-03-14`;

const badgeHtml = (lang: Lang, alt: string) =>
  `<a href="${MINIMAL_EXAMPLE}" target="_blank" rel="noopener">
  <img src="${SITE_URL}/badges/add-to-openathlete-${lang}.svg"
       alt="${alt}" width="236" height="40">
</a>`;

const badgeInlineSvg = (alt: string) =>
  `<a href="${MINIMAL_EXAMPLE}" target="_blank" rel="noopener" aria-label="${alt}">
  <svg xmlns="http://www.w3.org/2000/svg" width="236" height="40" viewBox="0 0 236 40" role="img" aria-hidden="true">
    <rect width="236" height="40" rx="20" fill="#050c34"/>
    <path d="M13 28 20.5 13l5.5 8.5 3.5-4.5 6.5 11z" fill="#4CFFA9"/>
    <text x="46" y="25" fill="#fff" font-family="system-ui,sans-serif" font-size="14"
          font-weight="600" textLength="174" lengthAdjust="spacingAndGlyphs">${alt}</text>
  </svg>
</a>`;

const TEXT = {
  en: {
    title: 'Add a race to OpenAthlete from your website',
    description:
      'Race calendars, organisers and registration platforms: let athletes add a race to their OpenAthlete calendar in one click, with a plain link.',
    intro:
      'A plain link opens OpenAthlete with the race already filled in: name, date, sport, distance, place and links. No API key, no script, no sign-up for you.',
    promise:
      'The athlete always checks and confirms the race. Nothing is sent to OpenAthlete, and nothing is saved, until they do: the link only fills in a form.',
    formatTitle: 'The link',
    formatIntro:
      'Encode each value (encodeURIComponent). Only name and date are required; any other invalid parameter is ignored, never blocking.',
    paramsTitle: 'Parameters',
    param: 'Parameter',
    meaning: 'Meaning',
    params: {
      name: 'Name of the race, 100 characters at most. Required.',
      date: 'Day of the race, YYYY-MM-DD, local to the race. Required.',
      time: 'Start time, HH:mm, 24-hour clock. Without it, the race sits at midday.',
      sport: 'One of the sport codes below; RUNNING otherwise.',
      distance: 'Distance in metres (42195 for a marathon).',
      elevation: 'Elevation gain in metres.',
      location: 'Where it takes place, 200 characters at most.',
      link: 'A link, written label|https://…, cut at the first "|". Up to 5 links, https only.',
      source:
        'Your site, as a short slug (lowercase letters, digits and "-"). Shown to the athlete.',
      ref: 'Your id for the race, 100 characters at most. With source, it keeps the race from being added twice: the athlete gets the race they already have, and may update it.',
      utm: 'Campaign parameters, as on any link.',
    },
    sportsTitle: 'Sport codes',
    examplesTitle: 'Examples',
    fullExample: 'A full link:',
    minimalExample: 'The shortest link:',
    badgeTitle: 'The badge',
    badgeIntro:
      'Copy one of these snippets and put your link in href. Both are light and load no script.',
    badgeImage: 'With the hosted image:',
    badgeInline:
      'Inline, with no request to openathlete.org until the athlete clicks:',
    badgeAlt: 'Prepare with OpenAthlete',
    selfHostedTitle: 'Self-hosted instances',
    selfHosted:
      'The same route works on every OpenAthlete instance, without configuration: replace app.openathlete.org with the address of the instance.',
    devDocs: 'Developer documentation',
  },
  fr: {
    title: 'Ajouter une course à OpenAthlete depuis votre site',
    description:
      'Calendriers de courses, organisateurs, plateformes d’inscription : permettez aux athlètes d’ajouter une course à leur calendrier OpenAthlete en un clic, avec un simple lien.',
    intro:
      'Un simple lien ouvre OpenAthlete avec la course déjà remplie : nom, date, sport, distance, lieu et liens. Ni clé d’API, ni script, ni inscription de votre côté.',
    promise:
      'L’athlète vérifie et valide toujours la course. Aucune donnée n’est envoyée à OpenAthlete, et rien n’est enregistré, tant qu’il ne l’a pas fait : le lien ne fait que remplir un formulaire.',
    formatTitle: 'Le lien',
    formatIntro:
      'Encodez chaque valeur (encodeURIComponent). Seuls name et date sont obligatoires ; tout autre paramètre invalide est ignoré, sans bloquer.',
    paramsTitle: 'Paramètres',
    param: 'Paramètre',
    meaning: 'Rôle',
    params: {
      name: 'Nom de la course, 100 caractères au plus. Obligatoire.',
      date: 'Jour de la course, AAAA-MM-JJ, à l’heure locale de la course. Obligatoire.',
      time: 'Heure de départ, HH:mm sur 24 heures. Sans elle, la course est placée à midi.',
      sport: 'Un des codes de sport ci-dessous ; RUNNING sinon.',
      distance: 'Distance en mètres (42195 pour un marathon).',
      elevation: 'Dénivelé positif en mètres.',
      location: 'Lieu de la course, 200 caractères au plus.',
      link: 'Un lien, écrit libellé|https://…, découpé au premier « | ». Jusqu’à 5 liens, en https uniquement.',
      source:
        'Votre site, sous forme de court identifiant (minuscules, chiffres et « - »). Affiché à l’athlète.',
      ref: 'Votre identifiant de la course, 100 caractères au plus. Avec source, il évite d’ajouter deux fois la même course : l’athlète retrouve celle qu’il a déjà, et peut la mettre à jour.',
      utm: 'Paramètres de campagne, comme sur tout lien.',
    },
    sportsTitle: 'Codes de sport',
    examplesTitle: 'Exemples',
    fullExample: 'Un lien complet :',
    minimalExample: 'Le lien le plus court :',
    badgeTitle: 'Le badge',
    badgeIntro:
      'Copiez l’un de ces extraits et mettez votre lien dans href. Les deux sont légers et ne chargent aucun script.',
    badgeImage: 'Avec l’image hébergée :',
    badgeInline:
      'En ligne, sans aucune requête vers openathlete.org avant le clic de l’athlète :',
    badgeAlt: 'Préparer avec OpenAthlete',
    selfHostedTitle: 'Instances auto-hébergées',
    selfHosted:
      'La même route fonctionne sur chaque instance d’OpenAthlete, sans configuration : remplacez app.openathlete.org par l’adresse de l’instance.',
    devDocs: 'Documentation développeur',
  },
} as const;

const PARAMS = [
  'name',
  'date',
  'time',
  'sport',
  'distance',
  'elevation',
  'location',
  'link',
  'source',
  'ref',
] as const;

// eslint-disable-next-line react-refresh/only-export-components
export async function generateMetadata({ params }: Props) {
  const locale = initLocale((await params).locale);
  const text = TEXT[langOf(locale)];
  return {
    ...pageMetadata({
      locale,
      path: '/add-a-race',
      title: `${text.title} | OpenAthlete`,
      description: text.description,
      locales: ADD_A_RACE_LOCALES,
    }),
    // The English shown in other languages would duplicate it
    ...(langOf(locale) !== locale && {
      robots: { index: false, follow: true },
    }),
  };
}

function Code({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-xl bg-ink p-4 text-[0.8rem] leading-6 text-white/90">
      <code>{children}</code>
    </pre>
  );
}

export default async function AddARacePage({ params }: Props) {
  const locale = initLocale((await params).locale);
  const lang = langOf(locale);
  const text = TEXT[lang];

  return (
    <Container>
      <article
        lang={lang}
        className={cn(
          proseStyles,
          'prose-base sm:prose-lg mx-auto max-w-[46rem] py-14 sm:py-20',
        )}
      >
        <h1>{text.title}</h1>
        <p className="lead">{text.intro}</p>
        <blockquote>
          <p>
            <strong>{text.promise}</strong>
          </p>
        </blockquote>

        <h2>{text.formatTitle}</h2>
        <Code>
          {`${ROUTE}?name=…&date=YYYY-MM-DD[&time=HH:mm][&sport=…]
  [&distance=…][&elevation=…][&location=…]
  [&link=label|https://…]…
  [&source=…][&ref=…][&utm_*=…]`}
        </Code>
        <p>{text.formatIntro}</p>

        <h2>{text.paramsTitle}</h2>
        <table>
          <thead>
            <tr>
              <th>{text.param}</th>
              <th>{text.meaning}</th>
            </tr>
          </thead>
          <tbody>
            {PARAMS.map((param) => (
              <tr key={param}>
                <td>
                  <code>{param}</code>
                </td>
                <td>{text.params[param]}</td>
              </tr>
            ))}
            <tr>
              <td>
                <code>utm_*</code>
              </td>
              <td>{text.params.utm}</td>
            </tr>
          </tbody>
        </table>

        <h3>{text.sportsTitle}</h3>
        <p className="text-[0.9rem]">
          {Object.values(SPORT_TYPE).map((sport, index) => (
            <span key={sport}>
              {index > 0 && ', '}
              <code>{sport}</code>
            </span>
          ))}
        </p>

        <h2>{text.examplesTitle}</h2>
        <p>{text.fullExample}</p>
        <Code>{FULL_EXAMPLE}</Code>
        <p>{text.minimalExample}</p>
        <Code>{MINIMAL_EXAMPLE}</Code>

        <h2>{text.badgeTitle}</h2>
        <p>{text.badgeIntro}</p>
        <p>
          <a href={MINIMAL_EXAMPLE} target="_blank" rel="noopener">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/badges/add-to-openathlete-${lang}.svg`}
              alt={text.badgeAlt}
              width={236}
              height={40}
              className="!m-0"
            />
          </a>
        </p>
        <p>{text.badgeImage}</p>
        <Code>{badgeHtml(lang, text.badgeAlt)}</Code>
        <p>{text.badgeInline}</p>
        <Code>{badgeInlineSvg(text.badgeAlt)}</Code>

        <h2>{text.selfHostedTitle}</h2>
        <p>{text.selfHosted}</p>
        <p>
          <a href={`${DOCS_URL}/docs/guides/add-competition-link`}>
            {text.devDocs}
          </a>
        </p>
      </article>
    </Container>
  );
}
