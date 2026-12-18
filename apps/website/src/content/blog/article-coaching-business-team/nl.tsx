import Link from 'next/link';

import { ORGANISATION_PILOT } from '@openathlete/shared';

export function ContentNl() {
  return (
    <div>
      <p>
        Een coachingbedrijf met acht coaches is niet acht coaches. Atleten
        wisselen van coach, iemand neemt het over tijdens de vakantie, een
        hoofdcoach controleert de schema's, en de atleet schrijft zich in op
        jouw website, niet op die van een softwareleverancier. De meeste
        coachingsoftware is gebouwd voor één coach en zijn atleten, en wordt
        daarna per gebruiker verkocht. Dit moet je controleren als je er een
        kiest voor een team.
      </p>
      <h2>Heb je wel een organisatie nodig?</h2>
      <p>
        Als elke coach zijn eigen atleten, eigen prijzen en eigen naam houdt,
        dan niet: elke coach neemt zijn eigen Coach-plan, en dat is goedkoper.
        Een loop- of triatlonclub die trainingen deelt tussen leden heeft een
        eigen Club-plan. Een organisatie is voor een team waarvan de coaches
        atleten, een merk en een facturering delen.
      </p>
      <h2>1. Rollen die passen bij hoe je werkt</h2>
      <p>
        Eigenaren, beheerders, coaches en assistenten doen niet hetzelfde werk.
        Controleer of een coach elke atleet van het bedrijf kan volgen, of een
        assistent alleen de atleten van zijn groepen ziet, en of een atleet bij
        het wisselen van coach zijn hele geschiedenis behoudt.
      </p>
      <h2>2. Een prijs per aantal atleten, niet per coach</h2>
      <p>
        Prijzen per gebruiker straffen je voor het aannemen van mensen. Zoek een
        prijs die afhangt van het aantal atleten, met coaches en assistenten
        zonder meerkosten, zodat een parttime coach erbij in het voorjaar de
        factuur niet verandert. En je atleten zouden geen eigen abonnement nodig
        moeten hebben om hun trainingen op hun horloge te krijgen.
      </p>
      <h2>3. Jouw merk, en jouw facturering</h2>
      <p>
        Je atleten kopen jouw coaching, geen tool. Vraag of ze het platform
        kunnen openen op jouw adres, onder jouw naam en kleuren, en of een
        betaalde inschrijving op jouw website hun account kan aanmaken en hen
        aan hun coach kan koppelen. Bij OpenAthlete loopt de koppeling met de
        facturering via de gedocumenteerde API die onze eigen apps gebruiken; je
        eigen merk is nog niet gebouwd en wordt samen met de eerste organisaties
        uitgewerkt tijdens de opstart. Stel elke leverancier dezelfde vraag: wat
        werkt vandaag, en wat is een belofte?
      </p>
      <h2>4. Waar de gegevens staan, en hoe ze vertrekken</h2>
      <p>
        Je beheert gezondheidsgegevens van tientallen mensen. Weet waar de
        servers staan (OpenAthlete draait bij OVHcloud in Frankrijk, met
        versleutelde back-ups bij een andere aanbieder), lees de
        verwerkersovereenkomst, en controleer of het hele bedrijf zijn gegevens
        in één bestand kan exporteren. Een tool die je niet kunt verlaten, is
        een tool die zijn prijzen kan verhogen.
      </p>
      <h2>5. Een overstap die de training niet stillegt</h2>
      <p>
        Het moeilijke aan overstappen is niet de nieuwe tool, maar de oude
        gegevens. Geschiedenis importeer je uit TrainingPeaks, intervals.icu,
        Strava en Garmin; trainingsbibliotheken uit intervals.icu en
        trainingsbestanden. Vraag voor een heel team hulp bij de exports en de
        lijst met uitnodigingen.{' '}
        <Link href="/nl/blog/migrate-coaching-team-in-a-weekend">
          Hoe één coach 20 atleten in een weekend verhuisde
        </Link>
        .
      </p>
      <h2>Probeer het eerst met twee coaches</h2>
      <p>
        Verhuis niet het hele bedrijf in één keer. Begin met een pilot van{' '}
        {ORGANISATION_PILOT.days} dagen met {ORGANISATION_PILOT.coaches} coaches
        en hun atleten, en beslis dan met echte weken achter de rug. Openbare
        prijzen, wat vandaag werkt en wat gepland is, staan op de{' '}
        <Link href="/nl/organisations">pagina Organisaties</Link>.
      </p>
    </div>
  );
}
