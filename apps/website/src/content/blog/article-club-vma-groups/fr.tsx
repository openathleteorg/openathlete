import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentFr() {
  const p = supporterPriceVars('fr');
  return (
    <div>
      <p>
        Mardi, 19 h, la piste. Trente coureurs, des VMA de 12 à 18 km/h, et une
        séance au tableau&nbsp;: 10 × 400 m. Pour la moitié, c'est trop vite,
        pour l'autre moitié trop facile, et le coach passe l'échauffement à
        crier des temps. Voici comment donner à chacun la bonne séance sans en
        écrire trente.
      </p>
      <h2>Une séance, en % de VMA</h2>
      <p>
        Écrivez la séance une fois, en pourcentage de VMA&nbsp;: 10 × 400 m à
        95&nbsp;%, une minute de récupération. Le pourcentage est le même pour
        tous&nbsp;; le temps au 400 m, non. Un coureur à 15 km/h boucle 400 m à
        95&nbsp;% en 1'41 environ, un coureur à 13 km/h en 1'57 environ, un
        coureur à 17 km/h en 1'29 environ.
      </p>
      <p>
        Si les VMA de vos adhérents ne sont pas encore connues, commencez par un
        test&nbsp;: un demi-Cooper, 6 minutes à fond, suffit.{' '}
        <Link href="/fr/learn/vma">Ce qu'est la VMA et comment la tester</Link>.
      </p>
      <h2>Des groupes par VMA, pas par âge</h2>
      <p>
        Répartissez le club en trois ou quatre groupes de VMA proches&nbsp;:
        moins de 13,5, de 13,5 à 15,5, 15,5 et plus, par exemple. Dans un
        groupe, l'écart est assez faible pour courir ensemble, et le coach donne
        un temps par groupe au lieu d'un par coureur.
      </p>
      <p>
        Le <Link href="/fr/tools/vma-pace-table">tableau des allures VMA</Link>{' '}
        donne les temps du 100 m au 1&nbsp;000 m et la distance en 30 secondes
        et en une minute, de 80&nbsp;% à 110&nbsp;%. Tapez les VMA du groupe,
        séparées par des virgules, et imprimez le tableau pour la piste.
      </p>
      <h2>
        Garder les groupes ensemble&nbsp;: courir au temps, pas à la distance
      </h2>
      <p>
        Le problème des 400 m, c'est que le groupe rapide finit le premier et
        attend. Remplacez la distance par un temps&nbsp;: 10 × 1'30 à 100&nbsp;%
        de VMA. Chaque coureur s'arrête à son plot&nbsp;: environ 325 m à 13
        km/h, 375 m à 15 et 425 m à 17. Tout le monde part et récupère en même
        temps, et la séance reste une séance de groupe.
      </p>
      <p>
        Pareil pour le 30/30&nbsp;: à 100&nbsp;% de VMA, un coureur à 15 km/h
        parcourt 125 m en 30 secondes, un coureur à 13 environ 108 m, un coureur
        à 17 environ 142 m. Trois plots, un coup de sifflet.
      </p>
      <h2>Sur la montre de chaque coureur</h2>
      <p>
        Dans un espace club sur OpenAthlete, le coach planifie la séance pour
        tout un groupe d'un coup. Chaque coureur la reçoit avec sa propre VMA,
        l'allure sur la montre est donc la sienne, sur Garmin, COROS ou Suunto.
        Un coureur sans VMA apparaît avant que la séance n'arrive, et le coach
        est prévenu quand une cible manquante la bloque.
      </p>
      <p>
        Faites-en une séance club hebdomadaire&nbsp;: la piste du mardi arrive
        dans les calendriers du groupe quatre semaines à l'avance, les coureurs
        disent s'ils viennent, et le coach voit le nombre. Un seul message
        prévient tout le groupe quand la séance change.
      </p>
      <h2>Ce que ça coûte à un club</h2>
      <p>
        Créer un club est gratuit jusqu'à {p.clubAthletes} athlètes et{' '}
        {p.clubStaff} coachs, et les adhérents rejoignent gratuitement. Au-delà,
        l'offre Club coûte {p.clubYear} par an pour tout le club, jamais par
        adhérent. Détails sur la <Link href="/fr/clubs">page clubs</Link>.
      </p>
    </div>
  );
}
