import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentPl() {
  const p = supporterPriceVars('pl');
  return (
    <div>
      <p>
        Wtorek, 19:00, bieżnia. Trzydziestu biegaczy, VMA od 12 do 18 km/h i
        jeden trening na tablicy: 10 × 400 m. Dla połowy jest za szybki, dla
        drugiej połowy za łatwy, a trener spędza rozgrzewkę na wykrzykiwaniu
        czasów. Oto jak dać każdemu właściwy trening bez pisania trzydziestu.
      </p>
      <h2>Jeden trening w % VMA</h2>
      <p>
        Napisz trening raz, w procentach VMA: 10 × 400 m na 95%, minuta przerwy.
        Procent jest dla wszystkich ten sam, czas na każde 400 m już nie.
        Biegacz z VMA 15 km/h pokonuje 400 m na 95% w około 1:41, biegacz z 13
        km/h w około 1:57, a biegacz z 17 km/h w około 1:29.
      </p>
      <p>
        Jeśli nie znasz jeszcze VMA swoich członków, zacznij od testu: wystarczy
        6 minut biegu na maksa, czyli pół Coopera.{' '}
        <Link href="/pl/learn/vma">Czym jest VMA i jak ją zmierzyć</Link>.
      </p>
      <h2>Grupy według VMA, nie wieku</h2>
      <p>
        Podziel klub na trzy lub cztery grupy o zbliżonej VMA, na przykład:
        poniżej 13,5, od 13,5 do 15,5, od 15,5 w górę. W grupie różnica jest na
        tyle mała, że można biec razem, a trener podaje jeden czas na grupę
        zamiast jednego na biegacza.
      </p>
      <p>
        <Link href="/pl/tools/vma-pace-table">Tabela temp VMA</Link> podaje
        czasy od 100 m do 1000 m oraz dystans na 30 sekund i minutę, od 80% do
        110%. Wpisz VMA swoich grup, oddzielone przecinkami, i wydrukuj tabelę
        na bieżnię.
      </p>
      <h2>Trzymaj grupy razem: biegaj na czas, nie na dystans</h2>
      <p>
        Problem z odcinkami 400 m polega na tym, że szybka grupa kończy pierwsza
        i czeka. Zamień dystans na czas: 10 × 1:30 na 100% VMA. Każdy biegacz
        zatrzymuje się przy swoim pachołku: około 325 m przy 13 km/h, 375 m przy
        15 i 425 m przy 17. Wszyscy startują i odpoczywają razem, a trening
        zostaje treningiem grupowym.
      </p>
      <p>
        Tak samo z 30/30: na 100% VMA biegacz z 15 km/h pokonuje 125 m w 30
        sekund, z 13 około 108 m, z 17 około 142 m. Trzy pachołki, jeden
        gwizdek.
      </p>
      <h2>Na zegarku każdego biegacza</h2>
      <p>
        W przestrzeni klubu w OpenAthlete trener planuje trening dla całej grupy
        za jednym razem. Każdy biegacz dostaje go z własną VMA, więc tempo na
        zegarku jest jego, na Garminie, COROS lub Suunto. Biegacz bez VMA jest
        widoczny, zanim trening trafi do kalendarza, a trener dostaje
        informację, gdy brakujący cel go blokuje.
      </p>
      <p>
        Zrób z tego cotygodniowy trening klubowy: wtorkowa bieżnia trafia do
        kalendarzy grupy cztery tygodnie wcześniej, biegacze deklarują, czy
        przyjdą, a trener widzi liczbę chętnych. Gdy trening się przesuwa, jedna
        wiadomość trafia do całej grupy.
      </p>
      <h2>Ile to kosztuje klub</h2>
      <p>
        Założenie klubu jest darmowe do {p.clubAthletes} zawodników i{' '}
        {p.clubStaff} trenerów, a członkowie dołączają za darmo. Powyżej tego
        plan Club kosztuje {p.clubYear} rocznie za cały klub, nigdy za członka.
        Szczegóły na <Link href="/pl/clubs">stronie dla klubów</Link>.
      </p>
    </div>
  );
}
