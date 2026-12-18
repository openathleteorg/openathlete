import { TrackedLink } from '@/components/site/tracked-link';
import { migrationHelpUrl } from '@/lib/links';
import Link from 'next/link';

import { PLACEMENT, articlePrices } from './prices';

export function ContentNl() {
  const p = articlePrices('nl');
  return (
    <div>
      <p>
        Met 20 atleten van tool wisselen is spannend om één simpele reden:
        niemand mag een training missen. Hier is een plan in twee dagen,
        gebaseerd op wat de import van OpenAthlete echt doet, met wat tijd kost
        en wat niet.
      </p>
      <h2>Vooraf: zet niets uit</h2>
      <p>
        Houd je oude tool open tot zondagavond. Bij TrainingPeaks is bulkexport
        een Premium-functie: exporteer voordat je abonnement afloopt. Je atleten
        blijven trainen tijdens de verhuizing, en een nieuwere export die je
        later importeert maakt niets dubbel aan.
      </p>
      <h2>Zaterdagochtend: je bibliotheek</h2>
      <p>
        Maak je coachaccount aan, gratis, en open Instellingen &gt; Koppelingen
        &gt; Importeren vanaf een ander platform. Importeer eerst alleen in je
        bibliotheek: je gestructureerde trainingen komen daar met hun doelen,
        geordend in mappen.
      </p>
      <p>
        Vanuit TrainingPeaks upload je de trainingen die als .zwo, .fit, .erg of
        .mrc zijn geëxporteerd. Vanuit intervals.icu volstaat een API-sleutel.
        Nolio en Final Surge exporteren één training tegelijk: begin met de
        twintig die je het vaakst hergebruikt. De details per platform:{' '}
        <Link href="/nl/switch/trainingpeaks">TrainingPeaks</Link>,{' '}
        <Link href="/nl/switch/intervals-icu">intervals.icu</Link>,{' '}
        <Link href="/nl/switch/nolio">Nolio</Link>,{' '}
        <Link href="/nl/switch/final-surge">Final Surge</Link>.
      </p>
      <h2>Zaterdagmiddag: de uitnodigingen</h2>
      <p>
        Plak je lijst met adressen, of deel je uitnodigingslink. Een atleet
        zonder account krijgt een aanmeldlink; wie al een account heeft,
        accepteert met één klik. Vertel ze twee dingen: ze betalen niets, en ze
        houden hun geschiedenis.
      </p>
      <h2>Zaterdagavond: de horloges</h2>
      <p>
        Elke atleet koppelt zijn horloge en Strava. Strava haalt de hele
        geschiedenis op, Garmin en Suunto de laatste 30 dagen. COROS stuurt ook
        de hele geschiedenis, maar 50 bestanden per dag: een paar jaar duurt
        meerdere dagen. Records en trainingsbelasting worden daaruit opnieuw
        berekend.
      </p>
      <h2>Zondag: de kalenders</h2>
      <p>
        Vanuit TrainingPeaks is het één export per atleet, zo'n tien minuten per
        persoon: reken op drie tot vier uur voor twintig atleten. Kies de atleet
        bij het importeren. Zijn geplande trainingen, voorbij en komend, komen
        op dezelfde dagen, met de opmerkingen. Elke import toont eerst een
        voorbeeld voordat er iets wordt aangemaakt, en is met één klik ongedaan
        te maken.
      </p>
      <p>
        Vanuit intervals.icu één id per atleet. Vanuit Nolio of Final Surge is
        er geen kalender om te importeren: plan de komende week vanuit je
        bibliotheek door trainingen naar de kalender van elke atleet te slepen.
      </p>
      <p>
        Controleer zondagavond een maandagtraining op een horloge: geplande
        trainingen gaan naar Garmin, COROS en Suunto. Atleten met Polar volgen
        je trainingen in hun kalender.
      </p>
      <h2>Wat het kost</h2>
      <p>
        Je atleten betalen niets. Voor jou zijn {p.free} atleten gratis. Bij de
        zesde start Coach vanzelf voor {p.days} dagen, zonder kaart, tot{' '}
        {p.coach} atleten. Voor twintig heb je Coach Pro nodig: {p.coachProYear}{' '}
        per jaar, zonder atletenlimiet. Neem het voordat je de zestiende
        uitnodigt. Een vaste prijs, nooit per atleet. Prijzen gecontroleerd op
        11 december 2026; details op de{' '}
        <Link href="/nl/coaches">coachpagina</Link>.
      </p>
      <h2>Niet alleen bij de verhuizing</h2>
      <p>
        Een export die niet meewerkt, een heel team om over te zetten?{' '}
        <TrackedLink
          href={migrationHelpUrl(PLACEMENT)}
          event="cta_clicked"
          properties={{ placement: PLACEMENT, cta: 'migration_help' }}
        >
          Verhuis met ons
        </TrackedLink>
        . Jij stuurt je export, wij bereiden je bibliotheek en de uitnodigingen
        voor.
      </p>
    </div>
  );
}
