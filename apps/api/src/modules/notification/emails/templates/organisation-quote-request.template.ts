import {
  EmailLanguage,
  EmailPropsFromId,
  organisationTierFor,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { facts, heading, note, paragraph } from '../core/blocks';
import { renderEmail } from '../core/layout';

interface Translation {
  title: string;
  reply: string;
  labels: Record<
    'email' | 'organisation' | 'athletes' | 'coaches' | 'tier' | 'locale',
    string
  >;
  /** The public price of the tier that takes `athletes`, each month */
  tier: (athletes: number, eur: number, usd: number) => string;
  onQuote: string;
  note: string;
}

const translations: Record<EmailLanguage, Translation> = {
  ES: {
    title: 'Una estructura pide su presupuesto Organización',
    reply: 'Responde a este correo para enviarle el presupuesto.',
    labels: {
      email: 'Correo electrónico',
      organisation: 'Estructura',
      athletes: 'Atletas',
      coaches: 'Entrenadores',
      tier: 'Tramo público',
      locale: 'Idioma de la página',
    },
    tier: (athletes, eur, usd) =>
      `Hasta ${athletes} atletas: ${eur} € o ${usd} $ al mes, sin IVA`,
    onQuote: 'Más allá del último tramo: a medida',
    note: 'Enviado desde la calculadora del sitio web.',
  },
  FR: {
    title: 'Une structure demande son devis Organisation',
    reply: 'Répondez à cet email pour lui envoyer le devis.',
    labels: {
      email: 'Email',
      organisation: 'Structure',
      athletes: 'Athlètes',
      coaches: 'Coachs',
      tier: 'Palier public',
      locale: 'Langue de la page',
    },
    tier: (athletes, eur, usd) =>
      `Jusqu’à ${athletes} athlètes : ${eur} € ou ${usd} $ par mois, hors TVA`,
    onQuote: 'Au-delà du dernier palier : sur devis',
    note: 'Envoyé depuis le calculateur du site.',
  },
  EN: {
    title: 'A structure asks for its Organisation quote',
    reply: 'Reply to this email to send them the quote.',
    labels: {
      email: 'Email',
      organisation: 'Structure',
      athletes: 'Athletes',
      coaches: 'Coaches',
      tier: 'Public tier',
      locale: 'Page language',
    },
    tier: (athletes, eur, usd) =>
      `Up to ${athletes} athletes: €${eur} or $${usd} a month, before VAT`,
    onQuote: 'Beyond the last tier: priced by hand',
    note: 'Sent from the calculator of the website.',
  },
  IT: {
    title: 'Una struttura chiede il preventivo Organizzazione',
    reply: 'Rispondi a questa email per inviarle il preventivo.',
    labels: {
      email: 'Email',
      organisation: 'Struttura',
      athletes: 'Atleti',
      coaches: 'Coach',
      tier: 'Fascia pubblica',
      locale: 'Lingua della pagina',
    },
    tier: (athletes, eur, usd) =>
      `Fino a ${athletes} atleti: ${eur} € o ${usd} $ al mese, IVA esclusa`,
    onQuote: 'Oltre l’ultima fascia: su preventivo',
    note: 'Inviato dal calcolatore del sito.',
  },
  PT_BR: {
    title: 'Uma estrutura pede o orçamento Organização',
    reply: 'Responda a este e-mail para enviar o orçamento.',
    labels: {
      email: 'E-mail',
      organisation: 'Estrutura',
      athletes: 'Atletas',
      coaches: 'Treinadores',
      tier: 'Faixa pública',
      locale: 'Idioma da página',
    },
    tier: (athletes, eur, usd) =>
      `Até ${athletes} atletas: € ${eur} ou US$ ${usd} por mês, sem IVA`,
    onQuote: 'Além da última faixa: sob orçamento',
    note: 'Enviado pela calculadora do site.',
  },
  DE: {
    title: 'Eine Struktur bittet um ihr Organisation-Angebot',
    reply: 'Antworte auf diese E-Mail, um das Angebot zu senden.',
    labels: {
      email: 'E-Mail',
      organisation: 'Struktur',
      athletes: 'Athleten',
      coaches: 'Coaches',
      tier: 'Öffentliche Stufe',
      locale: 'Sprache der Seite',
    },
    tier: (athletes, eur, usd) =>
      `Bis ${athletes} Athleten: ${eur} € oder ${usd} $ pro Monat, ohne MwSt.`,
    onQuote: 'Über der letzten Stufe: individuelles Angebot',
    note: 'Gesendet vom Rechner der Website.',
  },
  PL: {
    title: 'Struktura prosi o wycenę planu Organizacja',
    reply: 'Odpowiedz na tego e-maila, aby wysłać wycenę.',
    labels: {
      email: 'E-mail',
      organisation: 'Struktura',
      athletes: 'Sportowcy',
      coaches: 'Trenerzy',
      tier: 'Próg publiczny',
      locale: 'Język strony',
    },
    tier: (athletes, eur, usd) =>
      `Do ${athletes} sportowców: ${eur} € lub ${usd} $ miesięcznie, bez VAT`,
    onQuote: 'Powyżej ostatniego progu: wycena indywidualna',
    note: 'Wysłane z kalkulatora na stronie.',
  },
  NL: {
    title: 'Een structuur vraagt haar Organisatie-offerte aan',
    reply: 'Beantwoord deze e-mail om de offerte te sturen.',
    labels: {
      email: 'E-mail',
      organisation: 'Structuur',
      athletes: 'Atleten',
      coaches: 'Coaches',
      tier: 'Publieke staffel',
      locale: 'Taal van de pagina',
    },
    tier: (athletes, eur, usd) =>
      `Tot ${athletes} atleten: € ${eur} of $ ${usd} per maand, excl. btw`,
    onQuote: 'Boven de laatste staffel: op offerte',
    note: 'Verzonden vanuit de calculator van de website.',
  },
};

/**
 * To the instance's team, in their language: who asks, for how many, and
 * the public price of their tier. Answering it reaches the structure (the
 * send sets their email as Reply-To).
 */
export function buildOrganisationQuoteRequestEmail({
  email,
  organisation,
  athletes,
  coaches,
  locale,
  language = Language.FR,
}: EmailPropsFromId<'organisation-quote-request'> & {
  language?: EmailLanguage;
}) {
  const t = translations[language];
  const tier = organisationTierFor(athletes);
  return renderEmail({
    language,
    title: t.title,
    preview: t.title,
    blocks: [
      heading(t.title),
      facts([
        { label: t.labels.email, value: email },
        ...(organisation
          ? [{ label: t.labels.organisation, value: organisation }]
          : []),
        { label: t.labels.athletes, value: String(athletes) },
        { label: t.labels.coaches, value: String(coaches) },
        {
          label: t.labels.tier,
          value: tier
            ? t.tier(
                tier.maxAthletes,
                tier.prices.eur.monthly / 100,
                tier.prices.usd.monthly / 100,
              )
            : t.onQuote,
        },
        ...(locale ? [{ label: t.labels.locale, value: locale }] : []),
      ]),
      paragraph(t.reply),
      note(t.note),
    ],
  });
}
