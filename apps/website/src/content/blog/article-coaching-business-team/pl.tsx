import Link from 'next/link';

import { ORGANISATION_PILOT } from '@openathlete/shared';

export function ContentPl() {
  return (
    <div>
      <p>
        Firma trenerska z ośmioma trenerami to nie ośmiu trenerów. Zawodnicy
        zmieniają trenera, ktoś zastępuje kolegę w wakacje, główny trener
        sprawdza plany, a zawodnik zapisuje się na Twojej stronie, nie na
        stronie dostawcy oprogramowania. Większość programów dla trenerów jest
        zbudowana dla jednego trenera i jego zawodników, a potem sprzedawana za
        stanowisko. Oto co sprawdzić, gdy wybierasz program dla zespołu.
      </p>
      <h2>Czy w ogóle potrzebujesz organizacji?</h2>
      <p>
        Jeśli każdy trener ma swoich zawodników, swoje ceny i swoje nazwisko, to
        nie: każdy trener bierze własny plan Coach, i tak jest taniej. Klub
        biegowy lub triathlonowy, który dzieli treningi między członków, ma
        własny plan Club. Organizacja jest dla zespołu, którego trenerzy dzielą
        zawodników, markę i rozliczenia.
      </p>
      <h2>1. Role, które pasują do Waszej pracy</h2>
      <p>
        Właściciele, administratorzy, trenerzy i asystenci to nie ta sama praca.
        Sprawdź, czy trener może prowadzić dowolnego zawodnika firmy, czy
        asystent widzi tylko zawodników swoich grup i czy przeniesienie
        zawodnika do innego trenera zachowuje całą jego historię.
      </p>
      <h2>2. Cena według liczby zawodników, nie trenerów</h2>
      <p>
        Cena za stanowisko karze Cię za zatrudnianie. Szukaj ceny zależnej od
        liczby zawodników, z trenerami i asystentami bez dopłat, tak aby dodanie
        trenera na pół etatu wiosną nie zmieniało faktury. A Twoi zawodnicy nie
        powinni potrzebować własnej subskrypcji, żeby dostać treningi na
        zegarek.
      </p>
      <h2>3. Twoja marka i Twoje rozliczenia</h2>
      <p>
        Twoi zawodnicy kupują Twój coaching, nie narzędzie. Zapytaj, czy mogą
        otwierać platformę pod Twoim adresem, z Twoją nazwą i kolorami, i czy
        płatna rejestracja na Twojej stronie może założyć im konto i połączyć
        ich z trenerem. W OpenAthlete połączenie z rozliczeniami działa przez
        udokumentowane API, z którego korzystają nasze własne aplikacje; Twoja
        własna marka nie jest jeszcze gotowa i powstanie z pierwszymi
        organizacjami podczas wdrożenia. Zadaj każdemu dostawcy to samo pytanie:
        co działa dziś, a co jest obietnicą?
      </p>
      <h2>4. Gdzie są dane i jak je zabrać</h2>
      <p>
        Przechowujesz dane o zdrowiu dziesiątek osób. Wiedz, gdzie są serwery
        (OpenAthlete działa w OVHcloud we Francji, z szyfrowanymi kopiami
        zapasowymi u innego dostawcy), przeczytaj umowę powierzenia
        przetwarzania danych i sprawdź, czy cała firma może wyeksportować swoje
        dane w jednym pliku. Narzędzie, którego nie możesz opuścić, to
        narzędzie, które może podnieść ceny.
      </p>
      <h2>5. Przeprowadzka, która nie przerywa treningów</h2>
      <p>
        Trudną częścią zmiany nie jest nowe narzędzie, tylko stare dane.
        Historia importuje się z TrainingPeaks, intervals.icu, Stravy i Garmina;
        biblioteki treningów z intervals.icu i z plików treningowych. Dla całego
        zespołu poproś o pomoc z eksportami i listą zaproszeń.{' '}
        <Link href="/pl/blog/migrate-coaching-team-in-a-weekend">
          Jak jeden trener przeniósł 20 zawodników w weekend
        </Link>
        .
      </p>
      <h2>Najpierw spróbuj z dwoma trenerami</h2>
      <p>
        Nie przenoś całej firmy naraz. Zacznij od pilotażu trwającego{' '}
        {ORGANISATION_PILOT.days} dni z {ORGANISATION_PILOT.coaches} trenerami i
        ich zawodnikami, a potem zdecyduj, mając za sobą prawdziwe tygodnie.
        Publiczne ceny, to, co działa dziś, i to, co jest planowane, znajdziesz
        na <Link href="/pl/organisations">stronie Organizacje</Link>.
      </p>
    </div>
  );
}
