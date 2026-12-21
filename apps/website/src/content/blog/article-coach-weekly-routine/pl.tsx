import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentPl() {
  const p = supporterPriceVars('pl');
  return (
    <div>
      <p>
        Przy pięciu zawodnikach możesz codziennie otwierać każdy kalendarz. Przy
        dwudziestu ten nawyk zjada Ci wieczory, a zawodnik, który potrzebował
        Cię we wtorek, i tak czeka do piątku. Rozwiązaniem nie jest więcej
        pracy, tylko stała rutyna: narzędzie mówi Ci, na kogo spojrzeć, a Ty
        poświęcasz czas właśnie tym osobom.
      </p>
      <h2>Poniedziałek rano: kto Cię potrzebuje?</h2>
      <p>
        Zacznij od przeglądu zespołu, nie od kalendarzy. Jedna tabela pokazuje
        dla każdego zawodnika treningi wykonane względem zaplanowanych,
        objętość, realizację planu oraz formę, zmęczenie i świeżość. Nad nią
        krótka lista tego, co warto dziś sprawdzić: ból zgłoszony po treningu, z
        miejscem i nasileniem; brak aktywności od kilku dni; nieprzeczytane
        wiadomości.
      </p>
      <p>
        Dodaj alerty na metryki, które są dla Ciebie ważne, na przykład rosnące
        tętno spoczynkowe. Potem otwieraj tylko zawodników z tej listy. W
        większość poniedziałków to trzy lub cztery osoby na dwadzieścia.
      </p>
      <h2>Pytaj, zamiast zgadywać</h2>
      <p>
        Liczby mówią, co się wydarzyło, a nie jak to było odczuwane. Krótka
        ankieta wysyłana co tydzień (zmęczenie, sen, stres, jak minął tydzień)
        wyłapuje to, czego zegarek nigdy nie zapisze: nową pracę, chore dziecko,
        kolano, które boli na zbiegach. Przygotuj ją raz z szablonu, wysyłaj co
        tydzień z kalendarza zawodnika i czytaj odpowiedzi obok treningów.{' '}
        <Link href="/pl/features/athlete-questionnaires">
          Jak działają ankiety dla zawodników
        </Link>
        .
      </p>
      <h2>Dziewięć dni w trzydzieści sekund</h2>
      <p>
        Gdy otwierasz zawodnika, do którego dawno nie zaglądałeś, poproś o
        skrót: co poszło dobrze, co wymaga Twojej uwagi, co możesz zrobić. Skrót
        czyta jego treningi, odpowiedzi i komentarze od Twojego ostatniego
        spojrzenia. Pod komentarzem możesz dostać szkic odpowiedzi, który
        wychodzi od jego słów. Poprawiasz go i wysyłasz: nic nigdy nie jest
        wysyłane za Ciebie. Ci asystenci trenera są w planach Coach;{' '}
        <Link href="/pl/features/ai-coach">
          co czytają i czego nigdy nie robią
        </Link>
        .
      </p>
      <h2>Planuj raz dla kilku zawodników</h2>
      <p>
        Dwudziestu zawodników rzadko potrzebuje dwudziestu różnych tygodni.
        Napisz trening lub tydzień raz, w procentach progu, VMA lub FTP, a potem
        skopiuj go kilku zawodnikom: każdy dostaje go we własnych strefach, a Ty
        widzisz, komu brakuje progu, zanim trening trafi do kalendarza. Jeśli
        piszesz tygodnie w notatce lub arkuszu, wklej tekst albo zrzut ekranu do
        kalendarza i sprawdź treningi, które z niego powstaną.
      </p>
      <p>
        Treningi trafiają na zegarki Garmin, COROS lub Suunto zawodników. W
        sobotę rano nie odpowiadasz już na pytanie „jakie to było tempo?”.
      </p>
      <h2>Piątek: zamknij tydzień</h2>
      <p>
        Piętnaście minut w piątek: odpowiedz na otwarte jeszcze komentarze do
        treningów, zapisz jako notatkę trenera to, co zawodnik powiedział
        mimochodem, i sprawdź, czy przyszły tydzień jest zaplanowany dla
        wszystkich. W poniedziałek przegląd zaczyna od czystej listy.
      </p>
      <h2>Ile to kosztuje</h2>
      <p>
        Twoi zawodnicy nic nie płacą. {p.free} zawodników prowadzisz za darmo.
        Coach kosztuje {p.coachYear} rocznie, do {p.coach} zawodników, Coach Pro{' '}
        {p.coachProYear} rocznie bez limitu zawodników, a pierwszy plan Coach
        nic nie kosztuje przez {p.days} dni. Stała cena, nigdy za zawodnika:
        szczegóły na <Link href="/pl/coaches">stronie dla trenerów</Link>, oraz{' '}
        <Link href="/pl/compare/coach-pricing">
          ile kosztują inne programy dla trenerów przy tej samej liczbie
          zawodników
        </Link>
        .
      </p>
    </div>
  );
}
