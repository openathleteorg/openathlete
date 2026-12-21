import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentNl() {
  const p = supporterPriceVars('nl');
  return (
    <div>
      <p>
        Met vijf atleten kun je elke dag elke kalender openen. Met twintig vreet
        die gewoonte je avonden op, en de atleet die je op dinsdag nodig had,
        wacht toch tot vrijdag. De oplossing is niet meer werken, maar een vaste
        routine: de tool vertelt je naar wie je moet kijken, en jij besteedt je
        tijd aan hen.
      </p>
      <h2>Maandagochtend: wie heeft je nodig?</h2>
      <p>
        Begin met het teamoverzicht, niet met de kalenders. Eén tabel toont per
        atleet de gedane trainingen tegenover de geplande, het volume, de
        naleving van het plan, en fitheid, vermoeidheid en vorm. Daarboven een
        korte lijst van wat vandaag aandacht verdient: pijn gemeld na een
        training, met waar en hoe erg; al een paar dagen geen activiteit;
        berichten die je nog niet hebt gelezen.
      </p>
      <p>
        Stel meldingen in op de metingen die voor jou tellen, zoals een
        rusthartslag die oploopt. Open daarna alleen de atleten op die lijst. Op
        de meeste maandagen zijn dat er drie of vier van de twintig.
      </p>
      <h2>Vraag het, in plaats van te gokken</h2>
      <p>
        Cijfers zeggen wat er gebeurde, niet hoe het voelde. Een korte
        vragenlijst die je elke week stuurt (vermoeidheid, slaap, stress, hoe de
        week ging) vangt op wat een horloge nooit registreert: een nieuwe baan,
        een ziek kind, een knie die pijn doet bij het afdalen. Maak hem één keer
        vanuit een sjabloon, stuur hem elke week vanuit hun kalender, en lees de
        antwoorden naast de training.{' '}
        <Link href="/nl/features/athlete-questionnaires">
          Hoe vragenlijsten voor atleten werken
        </Link>
        .
      </p>
      <h2>Negen dagen in dertig seconden</h2>
      <p>
        Open je een atleet waar je al een tijd niet naar hebt gekeken, vraag dan
        om een samenvatting: wat goed ging, wat jou nodig heeft, wat je zou
        kunnen doen. Ze leest de trainingen, antwoorden en opmerkingen sinds je
        laatste blik. Onder een opmerking kun je een conceptantwoord krijgen dat
        vertrekt vanuit hun eigen woorden. Je past het aan en verstuurt het: er
        wordt nooit iets voor jou verstuurd. Deze hulpmiddelen voor coaches
        horen bij de Coach-plannen;{' '}
        <Link href="/nl/features/ai-coach">wat ze lezen en nooit doen</Link>.
      </p>
      <h2>Eén keer plannen voor meerdere atleten</h2>
      <p>
        Twintig atleten hebben zelden twintig verschillende weken nodig. Schrijf
        een training of een week één keer, in procenten van drempel, VMA of FTP,
        en kopieer die naar meerdere atleten: ieder krijgt hem in zijn eigen
        zones, en je ziet wie een drempel mist voordat hij in de kalender staat.
        Schrijf je je weken in een notitie of een spreadsheet, plak dan de tekst
        of een screenshot in de kalender en controleer de trainingen die eruit
        voortkomen.
      </p>
      <p>
        De trainingen gaan naar de Garmin-, COROS- of Suunto-horloges van de
        atleten. Op zaterdagochtend hoef je niet meer te antwoorden op „welk
        tempo was het ook alweer?”.
      </p>
      <h2>Vrijdag: de week afsluiten</h2>
      <p>
        Een kwartier op vrijdag: beantwoord de opmerkingen bij trainingen die
        nog openstaan, bewaar als coachnotitie wat een atleet terloops zei, en
        controleer of de volgende week voor iedereen gepland is. Op maandag
        begint het overzicht weer met een schone lijst.
      </p>
      <h2>Wat het kost</h2>
      <p>
        Je atleten betalen niets. Je begeleidt {p.free} atleten gratis. Coach
        kost {p.coachYear} per jaar voor maximaal {p.coach} atleten, Coach Pro{' '}
        {p.coachProYear} per jaar zonder limiet op atleten, en het eerste
        Coach-plan kost {p.days} dagen niets. Een vaste prijs, nooit per atleet:
        details op de <Link href="/nl/coaches">pagina voor coaches</Link>, en{' '}
        <Link href="/nl/compare/coach-pricing">
          wat andere coachingsoftware kost voor hetzelfde aantal atleten
        </Link>
        .
      </p>
    </div>
  );
}
