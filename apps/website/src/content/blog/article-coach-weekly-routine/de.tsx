import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentDe() {
  const p = supporterPriceVars('de');
  return (
    <div>
      <p>
        Mit fünf Athleten kannst du jeden Tag jeden Kalender öffnen. Mit zwanzig
        frisst diese Gewohnheit deine Abende, und der Athlet, der dich am
        Dienstag gebraucht hätte, wartet trotzdem bis Freitag. Die Lösung ist
        nicht mehr Arbeit, sondern eine feste Routine: Das Tool sagt dir, wen du
        dir ansehen solltest, und du nimmst dir Zeit für genau diese Leute.
      </p>
      <h2>Montagmorgen: Wer braucht dich?</h2>
      <p>
        Fang mit der Teamübersicht an, nicht mit den Kalendern. Eine Tabelle
        zeigt für jeden Athleten erledigte gegenüber geplanten Einheiten,
        Umfang, Planerfüllung sowie Fitness, Ermüdung und Form. Darüber steht
        eine kurze Liste mit dem, was heute einen Blick verdient: Schmerzen nach
        einer Einheit, mit Ort und Stärke; mehrere Tage ohne Aktivität;
        ungelesene Nachrichten.
      </p>
      <p>
        Lege Alarme für die Werte an, die dir wichtig sind, etwa einen
        steigenden Ruhepuls. Öffne dann nur die Athleten auf dieser Liste. An
        den meisten Montagen sind es drei oder vier von zwanzig.
      </p>
      <h2>Frag, statt zu raten</h2>
      <p>
        Zahlen sagen, was passiert ist, nicht wie es sich angefühlt hat. Ein
        kurzer Fragebogen jede Woche (Müdigkeit, Schlaf, Stress, wie die Woche
        lief) erfasst, was keine Uhr aufzeichnet: einen neuen Job, ein krankes
        Kind, ein Knie, das bergab schmerzt. Erstell ihn einmal aus einer
        Vorlage, verschick ihn jede Woche aus dem Kalender der Athleten und lies
        die Antworten neben dem Training.{' '}
        <Link href="/de/features/athlete-questionnaires">
          So funktionieren Athleten-Fragebögen
        </Link>
        .
      </p>
      <h2>Neun Tage in dreißig Sekunden lesen</h2>
      <p>
        Wenn du einen Athleten öffnest, den du länger nicht angesehen hast,
        bitte um eine Zusammenfassung: was gut lief, was dich braucht, was du
        tun könntest. Sie liest seine Einheiten, seine Antworten und seine
        Kommentare seit deinem letzten Blick. Unter einem Kommentar bekommst du
        einen Antwortentwurf, der von seinen Worten ausgeht. Du bearbeitest ihn
        und schickst ihn ab: Nichts wird je für dich verschickt. Diese
        Coach-Helfer gehören zu den Coach-Plänen;{' '}
        <Link href="/de/features/ai-coach">
          was sie lesen und was sie nie tun
        </Link>
        .
      </p>
      <h2>Einmal planen für mehrere Athleten</h2>
      <p>
        Zwanzig Athleten brauchen selten zwanzig verschiedene Wochen. Schreib
        eine Einheit oder eine Woche einmal, in Prozent der Schwelle, der VMA
        oder der FTP, und kopier sie zu mehreren Athleten: Jeder bekommt sie in
        seinen eigenen Zonen, und du siehst, wem eine Schwelle fehlt, bevor die
        Einheit ankommt. Wenn du deine Wochen in einer Notiz oder Tabelle
        schreibst, füg den Text oder einen Screenshot in den Kalender ein und
        prüf die Einheiten, die daraus entstehen.
      </p>
      <p>
        Die Einheiten gehen auf die Garmin-, COROS- oder Suunto-Uhren der
        Athleten. Du beantwortest am Samstagmorgen nicht mehr &quot;welches
        Tempo war das noch mal?&quot;.
      </p>
      <h2>Freitag: den Kreis schließen</h2>
      <p>
        Fünfzehn Minuten am Freitag: Beantworte die offenen Kommentare zu
        Einheiten, halte als Coach-Notiz fest, was ein Athlet nebenbei erwähnt
        hat, und prüfe, ob die nächste Woche für alle geplant ist. Am Montag
        beginnt die Übersicht wieder mit einer sauberen Liste.
      </p>
      <h2>Was es kostet</h2>
      <p>
        Deine Athleten zahlen nichts. {p.free} Athleten betreust du kostenlos.
        Coach kostet {p.coachYear} im Jahr für bis zu {p.coach} Athleten, Coach
        Pro {p.coachProYear} im Jahr ohne Athletenlimit, und der erste
        Coach-Plan kostet {p.days} Tage lang nichts. Ein Festpreis, nie pro
        Athlet: Details auf der <Link href="/de/coaches">Coach-Seite</Link>, und{' '}
        <Link href="/de/compare/coach-pricing">
          was andere Coaching-Software für dasselbe Team kostet
        </Link>
        .
      </p>
    </div>
  );
}
