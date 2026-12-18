import Link from 'next/link';

import { ORGANISATION_PILOT } from '@openathlete/shared';

export function ContentDe() {
  return (
    <div>
      <p>
        Ein Coaching-Unternehmen mit acht Trainern ist nicht einfach acht
        Trainer. Athleten wechseln den Trainer, jemand vertritt in den Ferien,
        ein Cheftrainer prüft die Pläne, und der Athlet meldet sich auf deiner
        Website an, nicht bei einem Softwareanbieter. Die meiste
        Coaching-Software ist für einen Trainer und seine Athleten gebaut und
        wird dann pro Platz verkauft. Darauf solltest du achten, wenn du eine
        für ein Team auswählst.
      </p>
      <h2>Brauchst du überhaupt eine Organisation?</h2>
      <p>
        Wenn jeder Trainer seine eigenen Athleten, seine eigenen Preise und
        seinen eigenen Namen behält, nicht: Jeder nimmt seinen eigenen
        Coach-Plan, und das ist günstiger. Ein Lauf- oder Triathlonverein, der
        Einheiten unter seinen Mitgliedern teilt, hat seinen eigenen Club-Plan.
        Eine Organisation ist für ein Team, dessen Trainer Athleten, eine Marke
        und eine Abrechnung teilen.
      </p>
      <h2>1. Rollen, die zu eurer Arbeitsweise passen</h2>
      <p>
        Inhaber, Admins, Trainer und Assistenten machen nicht dieselbe Arbeit.
        Prüfe, ob ein Trainer jeden Athleten des Unternehmens betreuen kann, ob
        ein Assistent nur die Athleten seiner Gruppen sieht und ob ein Athlet
        beim Wechsel zu einem anderen Trainer seine ganze Historie behält.
      </p>
      <h2>2. Ein Preis nach Athleten, nicht nach Trainern</h2>
      <p>
        Preise pro Platz bestrafen dich fürs Einstellen. Such einen Preis nach
        Anzahl der Athleten, mit Trainern und Assistenten ohne Aufpreis, damit
        ein Teilzeittrainer im Frühjahr die Rechnung nicht verändert. Und deine
        Athleten sollten kein eigenes Abo brauchen, um ihre Einheiten auf die
        Uhr zu bekommen.
      </p>
      <h2>3. Deine Marke und deine Abrechnung</h2>
      <p>
        Deine Athleten kaufen dein Coaching, kein Tool. Frag, ob sie die
        Plattform unter deiner Adresse, mit deinem Namen und deinen Farben
        öffnen können und ob eine bezahlte Anmeldung auf deiner Website ihr
        Konto anlegen und sie mit ihrem Trainer verknüpfen kann. Bei OpenAthlete
        läuft die Anbindung an die Abrechnung über die dokumentierte API, die
        unsere eigenen Apps nutzen; die eigene Marke ist noch nicht gebaut und
        wird mit den ersten Organisationen bei der Einrichtung umgesetzt. Stell
        jedem Anbieter dieselbe Frage: Was läuft heute, und was ist ein
        Versprechen?
      </p>
      <h2>4. Wo die Daten liegen und wie sie gehen</h2>
      <p>
        Du verwaltest Gesundheitsdaten von Dutzenden Menschen. Wisse, wo die
        Server stehen (OpenAthlete läuft bei OVHcloud in Frankreich, mit
        verschlüsselten Backups bei einem anderen Anbieter), lies die
        Bedingungen zur Auftragsverarbeitung und prüfe, ob das ganze Unternehmen
        seine Daten in einer Datei exportieren kann. Ein Tool, das du nicht
        verlassen kannst, ist ein Tool, das seine Preise erhöhen kann.
      </p>
      <h2>5. Ein Umzug, der das Training nicht stoppt</h2>
      <p>
        Das Schwierige am Wechsel ist nicht das neue Tool, sondern die alten
        Daten. Die Historie kommt aus TrainingPeaks, intervals.icu, Strava und
        Garmin; Einheitenbibliotheken aus intervals.icu und Workout-Dateien. Für
        ein ganzes Team bitte um Hilfe bei den Exporten und der Einladungsliste.{' '}
        <Link href="/de/blog/migrate-coaching-team-in-a-weekend">
          Wie ein Trainer 20 Athleten an einem Wochenende umgezogen hat
        </Link>
        .
      </p>
      <h2>Erst mit zwei Trainern testen</h2>
      <p>
        Zieh nicht das ganze Unternehmen auf einmal um. Starte mit einem Pilot
        über {ORGANISATION_PILOT.days} Tage mit {ORGANISATION_PILOT.coaches}{' '}
        Trainern und ihren Athleten und entscheide mit echten Wochen im Rücken.
        Öffentliche Preise, was heute läuft und was geplant ist, stehen auf der{' '}
        <Link href="/de/organisations">Organisationen-Seite</Link>.
      </p>
    </div>
  );
}
