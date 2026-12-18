import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentDe() {
  const p = supporterPriceVars('de');
  return (
    <div>
      <p>
        Dienstag, 19 Uhr, auf der Bahn. Dreißig Läufer, VMAs von 12 bis 18 km/h,
        und eine einzige Einheit an der Tafel: 10 × 400 m. Für die eine Hälfte
        ist sie zu schnell, für die andere zu leicht, und der Trainer verbringt
        das Aufwärmen damit, Zeiten zu rufen. So bekommt jeder die richtige
        Einheit, ohne dass du dreißig schreibst.
      </p>
      <h2>Eine Einheit, in % der VMA</h2>
      <p>
        Schreib die Einheit einmal, in Prozent der VMA: 10 × 400 m bei 95 %,
        eine Minute Pause. Der Prozentsatz ist für alle gleich, die Zeit für 400
        m nicht. Ein Läufer mit 15 km/h läuft 400 m bei 95 % in etwa 1:41, einer
        mit 13 km/h in etwa 1:57, einer mit 17 km/h in etwa 1:29.
      </p>
      <p>
        Wenn die VMAs deiner Mitglieder noch nicht bekannt sind, fang mit einem
        Test an: 6 Minuten Vollgas, der halbe Cooper-Test, reichen.{' '}
        <Link href="/de/learn/vma">Was die VMA ist und wie man sie testet</Link>
        .
      </p>
      <h2>Gruppen nach VMA, nicht nach Alter</h2>
      <p>
        Teil den Verein in drei oder vier Gruppen mit ähnlicher VMA auf, zum
        Beispiel: unter 13,5, 13,5 bis 15,5, ab 15,5. Innerhalb einer Gruppe ist
        der Unterschied klein genug, um zusammen zu laufen, und der Trainer gibt
        eine Zeit pro Gruppe statt eine pro Läufer.
      </p>
      <p>
        Die <Link href="/de/tools/vma-pace-table">VMA-Tempotabelle</Link> gibt
        die Zeiten für 100 m bis 1.000 m und die Strecke in 30 Sekunden und in
        einer Minute, von 80 % bis 110 %. Gib die VMAs deiner Gruppe ein, durch
        Kommas getrennt, und druck die Tabelle für die Bahn aus.
      </p>
      <h2>Gruppen zusammenhalten: nach Zeit laufen, nicht nach Strecke</h2>
      <p>
        Das Problem bei 400-m-Wiederholungen: Die schnelle Gruppe ist zuerst
        fertig und wartet. Ersetz die Strecke durch eine Zeit: 10 × 1:30 bei 100
        % der VMA. Jeder Läufer stoppt an seinem eigenen Hütchen: etwa 325 m bei
        13 km/h, 375 m bei 15 und 425 m bei 17. Alle starten und erholen sich
        gemeinsam, und die Einheit bleibt eine Gruppeneinheit.
      </p>
      <p>
        Dasselbe gilt für 30/30: Bei 100 % der VMA schafft ein Läufer mit 15
        km/h 125 m in 30 Sekunden, einer mit 13 etwa 108 m, einer mit 17 etwa
        142 m. Drei Hütchen, ein Pfiff.
      </p>
      <h2>Auf der Uhr jedes Läufers</h2>
      <p>
        In einem Vereinsbereich auf OpenAthlete plant der Trainer die Einheit
        für eine ganze Gruppe auf einmal. Jeder Läufer bekommt sie mit seiner
        eigenen VMA, das Tempo auf der Uhr ist also seins, auf Garmin, COROS
        oder Suunto. Ein Läufer ohne VMA fällt auf, bevor die Einheit ankommt,
        und der Trainer erfährt es, wenn ein fehlender Zielwert sie blockiert.
      </p>
      <p>
        Mach daraus eine wöchentliche Vereinseinheit: Die Bahn am Dienstag
        landet vier Wochen im Voraus in den Kalendern der Gruppe, die Läufer
        sagen, ob sie kommen, und der Trainer sieht, wie viele es sind. Eine
        Nachricht erreicht die ganze Gruppe, wenn sich die Einheit verschiebt.
      </p>
      <h2>Was es einen Verein kostet</h2>
      <p>
        Einen Verein anzulegen ist kostenlos bis {p.clubAthletes} Athleten und{' '}
        {p.clubStaff} Trainer, und Mitglieder treten kostenlos bei. Darüber
        kostet der Club-Plan {p.clubYear} im Jahr für den ganzen Verein, nie pro
        Mitglied. Details auf der <Link href="/de/clubs">Vereinsseite</Link>.
      </p>
    </div>
  );
}
