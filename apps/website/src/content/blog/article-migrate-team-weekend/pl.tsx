import { TrackedLink } from '@/components/site/tracked-link';
import { migrationHelpUrl } from '@/lib/links';
import Link from 'next/link';

import { PLACEMENT, articlePrices } from './prices';

export function ContentPl() {
  const p = articlePrices('pl');
  return (
    <div>
      <p>
        Zmiana narzędzia z 20 zawodnikami budzi strach z prostego powodu: nikt
        nie może opuścić treningu. Oto plan na dwa dni, oparty na tym, co import
        OpenAthlete naprawdę robi, z tym, co zajmuje czas, i tym, co nie.
      </p>
      <h2>Zanim zaczniesz: niczego nie wyłączaj</h2>
      <p>
        Nie zamykaj starego narzędzia do niedzieli wieczorem. W TrainingPeaks
        masowy eksport to funkcja Premium: wyeksportuj dane przed końcem
        subskrypcji. Twoi zawodnicy trenują dalej w trakcie przeprowadzki, a
        nowszy eksport zaimportowany później niczego nie dubluje.
      </p>
      <h2>Sobota rano: Twoja biblioteka</h2>
      <p>
        Załóż konto trenera, za darmo, i otwórz Ustawienia &gt; Połączenia &gt;
        Importuj z innej platformy. Najpierw importuj tylko do biblioteki: Twoje
        treningi strukturalne trafiają tam z celami, posortowane w folderach.
      </p>
      <p>
        Z TrainingPeaks wgraj treningi wyeksportowane jako .zwo, .fit, .erg lub
        .mrc. Z intervals.icu wystarczy klucz API. Nolio i Final Surge
        eksportują jeden trening naraz: zacznij od dwudziestu, których używasz
        najczęściej. Szczegóły dla każdej platformy:{' '}
        <Link href="/pl/switch/trainingpeaks">TrainingPeaks</Link>,{' '}
        <Link href="/pl/switch/intervals-icu">intervals.icu</Link>,{' '}
        <Link href="/pl/switch/nolio">Nolio</Link>,{' '}
        <Link href="/pl/switch/final-surge">Final Surge</Link>.
      </p>
      <h2>Sobota po południu: zaproszenia</h2>
      <p>
        Wklej listę adresów albo udostępnij link z zaproszeniem. Zawodnik bez
        konta dostaje link do rejestracji; ten, kto ma już konto, akceptuje
        jednym kliknięciem. Powiedz im dwie rzeczy: nic nie płacą i zachowują
        swoją historię.
      </p>
      <h2>Sobota wieczorem: zegarki</h2>
      <p>
        Każdy zawodnik łączy zegarek i Stravę. Strava pobiera całą historię,
        Garmin i Suunto ostatnie 30 dni. COROS też wysyła całą historię, ale 50
        plików dziennie: kilka lat dociera przez kilka dni. Rekordy i obciążenie
        treningowe są przeliczane na tej podstawie.
      </p>
      <h2>Niedziela: kalendarze</h2>
      <p>
        Z TrainingPeaks to jeden eksport na zawodnika, około dziesięciu minut na
        każdego: licz trzy do czterech godzin na dwudziestu zawodników. Wybierz
        zawodnika przy imporcie. Jego zaplanowane treningi, przeszłe i przyszłe,
        trafiają na te same dni, z komentarzami. Każdy import pokazuje podgląd,
        zanim cokolwiek utworzy, i cofa się jednym kliknięciem.
      </p>
      <p>
        Z intervals.icu jeden identyfikator na zawodnika. Z Nolio czy Final
        Surge nie ma kalendarza do zaimportowania: zaplanuj najbliższy tydzień z
        biblioteki, przeciągając treningi do kalendarza każdego zawodnika.
      </p>
      <p>
        W niedzielę wieczorem sprawdź poniedziałkowy trening na zegarku:
        zaplanowane treningi trafiają na Garmin, COROS i Suunto. Zawodnicy z
        Polarem śledzą Twoje treningi w kalendarzu.
      </p>
      <h2>Ile to kosztuje</h2>
      <p>
        Twoi zawodnicy nic nie płacą. Dla Ciebie {p.free} zawodników jest za
        darmo. Przy szóstym Coach włącza się sam na {p.days} dni, bez karty, do{' '}
        {p.coach} zawodników. Przy dwudziestu potrzebujesz Coach Pro:{' '}
        {p.coachProYear} rocznie, bez limitu zawodników. Wykup go przed
        zaproszeniem szesnastego. To stała cena, nigdy za zawodnika. Ceny
        sprawdzone 11 grudnia 2026; szczegóły na{' '}
        <Link href="/pl/coaches">stronie dla trenerów</Link>.
      </p>
      <h2>Nie jesteś sam z przeprowadzką</h2>
      <p>
        Eksport, który nie współpracuje, cały zespół do przeniesienia?{' '}
        <TrackedLink
          href={migrationHelpUrl(PLACEMENT)}
          event="cta_clicked"
          properties={{ placement: PLACEMENT, cta: 'migration_help' }}
        >
          Przenieś się z nami
        </TrackedLink>
        . Wysyłasz eksport, a my przygotujemy bibliotekę i zaproszenia.
      </p>
    </div>
  );
}
