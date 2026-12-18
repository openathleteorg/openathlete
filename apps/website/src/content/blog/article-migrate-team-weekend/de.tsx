import { TrackedLink } from '@/components/site/tracked-link';
import { migrationHelpUrl } from '@/lib/links';
import Link from 'next/link';

import { PLACEMENT, articlePrices } from './prices';

export function ContentDe() {
  const p = articlePrices('de');
  return (
    <div>
      <p>
        Mit 20 Athleten das Tool zu wechseln macht aus einem einfachen Grund
        Angst: Niemand soll eine Einheit verpassen. Hier ist ein Plan für zwei
        Tage, gestützt auf das, was der Import von OpenAthlete wirklich tut, mit
        dem, was Zeit kostet, und dem, was keine kostet.
      </p>
      <h2>Vorher: Nichts abschalten</h2>
      <p>
        Lass dein altes Tool bis Sonntagabend offen. Bei TrainingPeaks ist der
        Sammelexport eine Premium-Funktion: Exportiere, bevor dein Abo endet.
        Deine Athleten trainieren während des Umzugs weiter, und ein neuerer
        Export, den du später importierst, legt nichts doppelt an.
      </p>
      <h2>Samstagvormittag: deine Bibliothek</h2>
      <p>
        Erstelle dein Coach-Konto, kostenlos, und öffne Einstellungen &gt;
        Verbindungen &gt; Von einer anderen Plattform importieren. Importiere
        zuerst nur in deine Bibliothek: Deine strukturierten Einheiten kommen
        mit ihren Zielen an, in Ordnern sortiert.
      </p>
      <p>
        Aus TrainingPeaks lädst du die als .zwo, .fit, .erg oder .mrc
        exportierten Einheiten hoch. Aus intervals.icu reicht ein API-Schlüssel.
        Nolio und Final Surge exportieren eine Einheit nach der anderen: Fang
        mit den zwanzig an, die du am häufigsten nutzt. Die Details je
        Plattform: <Link href="/de/switch/trainingpeaks">TrainingPeaks</Link>,{' '}
        <Link href="/de/switch/intervals-icu">intervals.icu</Link>,{' '}
        <Link href="/de/switch/nolio">Nolio</Link>,{' '}
        <Link href="/de/switch/final-surge">Final Surge</Link>.
      </p>
      <h2>Samstagnachmittag: die Einladungen</h2>
      <p>
        Füge deine Adressliste ein oder teile deinen Einladungslink. Ein Athlet
        ohne Konto bekommt einen Registrierungslink; wer schon eines hat, nimmt
        mit einem Klick an. Sag ihnen zwei Dinge: Sie zahlen nichts, und sie
        behalten ihre Historie.
      </p>
      <h2>Samstagabend: die Uhren</h2>
      <p>
        Jeder Athlet verbindet seine Uhr und Strava. Strava holt die ganze
        Historie, Garmin und Suunto die letzten 30 Tage. COROS schickt ebenfalls
        die ganze Historie, aber 50 Dateien pro Tag: Ein paar Jahre brauchen
        mehrere Tage. Bestleistungen und Trainingsbelastung werden daraus neu
        berechnet.
      </p>
      <h2>Sonntag: die Kalender</h2>
      <p>
        Aus TrainingPeaks ist es ein Export pro Athlet, etwa zehn Minuten pro
        Person: Rechne mit drei bis vier Stunden für zwanzig Athleten. Wähle
        beim Import den Athleten. Seine geplanten Einheiten, vergangene und
        kommende, landen an denselben Tagen, mit den Kommentaren. Jeder Import
        zeigt eine Vorschau, bevor etwas angelegt wird, und lässt sich mit einem
        Klick rückgängig machen.
      </p>
      <p>
        Aus intervals.icu eine ID pro Athlet. Aus Nolio oder Final Surge gibt es
        keinen Kalender zu importieren: Plane die kommende Woche aus deiner
        Bibliothek und zieh die Einheiten in den Kalender jedes Athleten.
      </p>
      <p>
        Prüfe am Sonntagabend eine Montagseinheit auf einer Uhr: Geplante
        Einheiten gehen an Garmin, COROS und Suunto. Athleten mit Polar folgen
        deinen Einheiten in ihrem Kalender.
      </p>
      <h2>Was es kostet</h2>
      <p>
        Deine Athleten zahlen nichts. Für dich sind {p.free} Athleten kostenlos.
        Beim sechsten startet Coach von selbst für {p.days} Tage, ohne Karte,
        bis {p.coach} Athleten. Für zwanzig brauchst du Coach Pro:{' '}
        {p.coachProYear} im Jahr, ohne Athletenlimit. Schließ es ab, bevor du
        den sechzehnten einlädst. Ein Festpreis, nie pro Athlet. Preise geprüft
        am 11. Dezember 2026; Details auf der{' '}
        <Link href="/de/coaches">Coach-Seite</Link>.
      </p>
      <h2>Nicht allein beim Umzug</h2>
      <p>
        Ein Export, der sich sträubt, ein ganzes Team, das mitkommen soll?{' '}
        <TrackedLink
          href={migrationHelpUrl(PLACEMENT)}
          event="cta_clicked"
          properties={{ placement: PLACEMENT, cta: 'migration_help' }}
        >
          Zieh mit uns um
        </TrackedLink>
        . Du schickst deinen Export, wir bereiten deine Bibliothek und die
        Einladungen vor.
      </p>
    </div>
  );
}
