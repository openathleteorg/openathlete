import Link from 'next/link';

import { ORGANISATION_PILOT } from '@openathlete/shared';

export function ContentFr() {
  return (
    <div>
      <p>
        Une structure de coaching de huit coachs, ce n'est pas huit coachs. Des
        athlètes changent de coach, quelqu'un remplace pendant les vacances, un
        coach référent relit les plans, et l'athlète s'inscrit sur votre site,
        pas sur celui d'un éditeur de logiciel. La plupart des logiciels de
        coaching sont pensés pour un coach et ses athlètes, puis vendus au
        siège. Voici ce qu'il faut vérifier quand on en choisit un pour une
        équipe.
      </p>
      <h2>Avez-vous vraiment besoin d'une organisation&nbsp;?</h2>
      <p>
        Si chaque coach garde ses athlètes, ses prix et son nom, non&nbsp;:
        chaque coach prend sa propre offre Coach, et c'est moins cher. Un club
        de course ou de triathlon qui partage des séances entre adhérents a sa
        propre offre Club. Une organisation, c'est pour une équipe dont les
        coachs partagent des athlètes, une marque et une facturation.
      </p>
      <h2>1. Des rôles qui collent à votre fonctionnement</h2>
      <p>
        Propriétaire, administrateur, coach et assistant ne font pas le même
        métier. Vérifiez qu'un coach peut suivre n'importe quel athlète de la
        structure, qu'un assistant ne voit que les athlètes de ses groupes, et
        que passer un athlète à un autre coach garde tout son historique.
      </p>
      <h2>2. Un prix par athlètes, pas par coach</h2>
      <p>
        Le prix au siège vous pénalise quand vous recrutez. Cherchez un prix
        fixé par nombre d'athlètes, avec coachs et assistants sans surcoût, pour
        qu'un coach à temps partiel ajouté au printemps ne change pas la
        facture. Et vos athlètes ne devraient pas avoir besoin d'un abonnement à
        eux pour recevoir leurs séances sur leur montre.
      </p>
      <h2>3. Votre marque, et votre facturation</h2>
      <p>
        Vos athlètes achètent votre coaching, pas un outil. Demandez s'ils
        peuvent ouvrir la plateforme à votre adresse, sous votre nom et vos
        couleurs, et si une inscription payée sur votre site peut ouvrir leur
        compte et les rattacher à leur coach. Sur OpenAthlete, le lien avec
        votre facturation passe par l'API documentée qu'utilisent nos propres
        applications&nbsp;; votre marque n'est pas encore construite et se
        prépare avec les premières organisations pendant la mise en place. Posez
        la même question à chaque éditeur&nbsp;: qu'est-ce qui tourne
        aujourd'hui, et qu'est-ce qui est une promesse&nbsp;?
      </p>
      <h2>4. Où vivent les données, et comment elles partent</h2>
      <p>
        Vous détenez des données de santé sur des dizaines de personnes. Sachez
        où sont les serveurs (OpenAthlete tourne chez OVHcloud en France, avec
        des sauvegardes chiffrées chez un autre prestataire), lisez les
        conditions de traitement des données, et vérifiez que toute la structure
        peut exporter ses données en un fichier. Un outil qu'on ne peut pas
        quitter est un outil qui peut augmenter ses prix.
      </p>
      <h2>5. Un changement qui n'arrête pas l'entraînement</h2>
      <p>
        Le plus dur dans un changement d'outil, ce n'est pas le nouvel outil, ce
        sont les anciennes données. L'historique s'importe depuis TrainingPeaks,
        intervals.icu, Strava et Garmin&nbsp;; les bibliothèques de séances
        depuis intervals.icu et des fichiers de séances. Pour toute une équipe,
        demandez de l'aide pour les exports et la liste d'invitations.{' '}
        <Link href="/fr/blog/migrate-coaching-team-in-a-weekend">
          Comment un coach a migré 20 athlètes en un week-end
        </Link>
        .
      </p>
      <h2>Essayez d'abord à deux coachs</h2>
      <p>
        Ne déplacez pas toute la structure d'un coup. Commencez par un pilote de{' '}
        {ORGANISATION_PILOT.days} jours avec {ORGANISATION_PILOT.coaches} coachs
        et leurs athlètes, puis décidez avec de vraies semaines derrière vous.
        Les prix publics, ce qui tourne aujourd'hui et ce qui est prévu sont sur
        la <Link href="/fr/organisations">page Organisations</Link>.
      </p>
    </div>
  );
}
