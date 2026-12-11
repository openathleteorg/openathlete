import { TrackedLink } from '@/components/site/tracked-link';
import { migrationHelpUrl } from '@/lib/links';
import Link from 'next/link';

import { PLACEMENT, articlePrices } from './prices';

export function ContentFr() {
  const p = articlePrices('fr');
  return (
    <div>
      <p>
        Changer d'outil avec 20 athlètes fait peur pour une raison simple&nbsp;:
        personne ne doit rater une séance. Voici un plan en deux jours, fondé
        sur ce que l'import d'OpenAthlete fait vraiment, avec ce qui prend du
        temps et ce qui n'en prend pas.
      </p>
      <h2>Avant de commencer&nbsp;: ne coupez rien</h2>
      <p>
        Gardez votre ancien outil ouvert jusqu'à dimanche soir. Sur
        TrainingPeaks, l'export en masse est réservé à Premium&nbsp;: exportez
        avant la fin de votre abonnement. Vos athlètes continuent de s'entraîner
        pendant la migration, et un export plus récent importé plus tard ne crée
        rien en double.
      </p>
      <h2>Samedi matin&nbsp;: votre bibliothèque</h2>
      <p>
        Créez votre compte coach, gratuit, puis ouvrez Paramètres &gt;
        Connecteurs &gt; Importer depuis une autre plateforme. Importez d'abord
        seulement dans votre bibliothèque&nbsp;: vos séances structurées y
        arrivent avec leurs cibles, rangées dans des dossiers.
      </p>
      <p>
        Depuis TrainingPeaks, déposez les séances exportées en .zwo, .fit, .erg
        ou .mrc. Depuis intervals.icu, une clé d'API suffit. Nolio et Final
        Surge n'exportent qu'une séance à la fois&nbsp;: commencez par les vingt
        que vous réutilisez le plus. Le détail par plateforme&nbsp;:{' '}
        <Link href="/fr/switch/trainingpeaks">TrainingPeaks</Link>,{' '}
        <Link href="/fr/switch/intervals-icu">intervals.icu</Link>,{' '}
        <Link href="/fr/switch/nolio">Nolio</Link>,{' '}
        <Link href="/fr/switch/final-surge">Final Surge</Link>.
      </p>
      <h2>Samedi après-midi&nbsp;: les invitations</h2>
      <p>
        Collez la liste de vos adresses, ou partagez votre lien d'invitation. Un
        athlète sans compte reçoit un lien d'inscription&nbsp;; celui qui en a
        déjà un accepte en un clic. Dites-leur deux choses&nbsp;: ils ne paient
        rien, et ils gardent leur historique.
      </p>
      <h2>Samedi soir&nbsp;: les montres</h2>
      <p>
        Chaque athlète connecte sa montre et Strava. Strava rapatrie tout
        l'historique, Garmin et Suunto les 30 derniers jours. COROS envoie aussi
        tout l'historique, mais 50 fichiers par jour&nbsp;: quelques années
        mettent plusieurs jours à arriver. Les records et la charge
        d'entraînement se recalculent à partir de là.
      </p>
      <h2>Dimanche&nbsp;: les calendriers</h2>
      <p>
        Depuis TrainingPeaks, c'est un export par athlète, une dizaine de
        minutes chacun&nbsp;: comptez trois à quatre heures pour vingt athlètes.
        Choisissez l'athlète au moment d'importer. Ses séances prévues, passées
        et à venir, arrivent aux mêmes jours, avec les commentaires. Chaque
        import montre un aperçu avant de créer quoi que ce soit, et s'annule en
        un clic.
      </p>
      <p>
        Depuis intervals.icu, un identifiant par athlète. Depuis Nolio ou Final
        Surge, il n'y a pas de calendrier à importer&nbsp;: planifiez la semaine
        qui vient depuis votre bibliothèque, en glissant les séances sur le
        calendrier de chacun.
      </p>
      <p>
        Dimanche soir, vérifiez une séance de lundi sur une montre&nbsp;: les
        séances planifiées partent vers Garmin, COROS et Suunto. Les athlètes
        sur Polar suivent vos séances dans leur calendrier.
      </p>
      <h2>Ce que ça coûte</h2>
      <p>
        Vos athlètes ne paient rien. Pour vous, {p.free} athlètes sont gratuits.
        Au sixième, l'offre Coach démarre seule pour {p.days} jours, sans carte,
        jusqu'à {p.coach} athlètes. Pour vingt, il faut Coach Pro&nbsp;:{' '}
        {p.coachProYear} par an, sans limite d'athlètes. Prenez-le avant
        d'inviter le seizième. C'est un prix fixe, jamais un prix par athlète.
        Prix vérifiés le 11 décembre 2026&nbsp;; le détail est sur la{' '}
        <Link href="/fr/coaches">page coachs</Link>.
      </p>
      <h2>Pas seul pour la migration</h2>
      <p>
        Un export qui résiste, un effectif entier à amener&nbsp;?{' '}
        <TrackedLink
          href={migrationHelpUrl(PLACEMENT)}
          event="cta_clicked"
          properties={{ placement: PLACEMENT, cta: 'migration_help' }}
        >
          Faites la migration avec nous
        </TrackedLink>
        . Vous envoyez votre export, on prépare votre bibliothèque et les
        invitations.
      </p>
    </div>
  );
}
