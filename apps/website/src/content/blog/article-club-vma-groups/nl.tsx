import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentNl() {
  const p = supporterPriceVars('nl');
  return (
    <div>
      <p>
        Dinsdag, 19.00 uur, de baan. Dertig lopers, VMA's van 12 tot 18 km/u, en
        één training op het bord: 10 × 400 m. Voor de helft is die te snel, voor
        de andere helft te makkelijk, en de trainer roept de hele warming-up
        tijden. Zo geef je iedereen de juiste training zonder er dertig te
        schrijven.
      </p>
      <h2>Eén training, in % van de VMA</h2>
      <p>
        Schrijf de training één keer, in procenten van de VMA: 10 × 400 m op
        95%, één minuut herstel. Het percentage is voor iedereen hetzelfde, de
        tijd per 400 m niet. Een loper met 15 km/u legt 400 m op 95% af in
        ongeveer 1:41, een loper met 13 km/u in ongeveer 1:57, een loper met 17
        km/u in ongeveer 1:29.
      </p>
      <p>
        Ken je de VMA van je leden nog niet, begin dan met een test: 6 minuten
        volle bak lopen, de halve Cooper, is genoeg.{' '}
        <Link href="/nl/learn/vma">Wat VMA is en hoe je die test</Link>.
      </p>
      <h2>Groepen op VMA, niet op leeftijd</h2>
      <p>
        Verdeel de club in drie of vier groepen met een vergelijkbare VMA,
        bijvoorbeeld: onder 13,5, van 13,5 tot 15,5, 15,5 en hoger. Binnen een
        groep is het verschil klein genoeg om samen te lopen, en de trainer
        geeft één tijd per groep in plaats van één per loper.
      </p>
      <p>
        De <Link href="/nl/tools/vma-pace-table">VMA-tempotabel</Link> geeft de
        tijden van 100 m tot 1000 m en de afstand voor 30 seconden en één
        minuut, van 80% tot 110%. Typ de VMA's van je groepen, gescheiden door
        komma's, en print de tabel voor op de baan.
      </p>
      <h2>Houd de groepen samen: loop op tijd, niet op afstand</h2>
      <p>
        Het probleem met herhalingen van 400 m is dat de snelle groep als eerste
        klaar is en wacht. Vervang de afstand door een tijd: 10 × 1:30 op 100%
        van de VMA. Elke loper stopt bij zijn eigen pion: ongeveer 325 m bij 13
        km/u, 375 m bij 15 en 425 m bij 17. Iedereen start en herstelt tegelijk,
        en de training blijft een groepstraining.
      </p>
      <p>
        Hetzelfde geldt voor 30/30: op 100% van de VMA legt een loper met 15
        km/u 125 m af in 30 seconden, een loper met 13 ongeveer 108 m, een met
        17 ongeveer 142 m. Drie pionnen, één fluitje.
      </p>
      <h2>Op het horloge van elke loper</h2>
      <p>
        In een clubruimte op OpenAthlete plant de trainer de training in één
        keer voor een hele groep. Elke loper krijgt hem met zijn eigen VMA, dus
        het tempo op het horloge is van hem, op Garmin, COROS of Suunto. Een
        loper zonder VMA valt op voordat de training in de kalender staat, en de
        trainer krijgt bericht als een ontbrekend doel hem blokkeert.
      </p>
      <p>
        Maak er een wekelijkse clubtraining van: de baantraining van dinsdag
        staat vier weken vooruit in de kalenders van de groep, lopers geven aan
        of ze komen, en de trainer ziet hoeveel. Eén bericht bereikt de hele
        groep als de training verschuift.
      </p>
      <h2>Wat het een club kost</h2>
      <p>
        Een club oprichten is gratis tot {p.clubAthletes} atleten en{' '}
        {p.clubStaff} trainers, en leden sluiten gratis aan. Daarboven kost het
        Club-plan {p.clubYear} per jaar voor de hele club, nooit per lid.
        Details op de <Link href="/nl/clubs">pagina voor clubs</Link>.
      </p>
    </div>
  );
}
