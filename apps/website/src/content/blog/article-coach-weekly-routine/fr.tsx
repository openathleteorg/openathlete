import { supporterPriceVars } from '@/lib/supporter-prices';
import Link from 'next/link';

export function ContentFr() {
  const p = supporterPriceVars('fr');
  return (
    <div>
      <p>
        Avec cinq athlètes, on peut ouvrir chaque calendrier tous les jours.
        Avec vingt, cette habitude mange vos soirées, et l'athlète qui avait
        besoin de vous mardi attend quand même vendredi. La solution n'est pas
        de travailler plus&nbsp;: c'est une routine fixe, où l'outil vous dit
        qui regarder et où vous passez votre temps sur eux.
      </p>
      <h2>Lundi matin&nbsp;: qui a besoin de vous&nbsp;?</h2>
      <p>
        Commencez par la vue d'ensemble, pas par les calendriers. Un tableau
        montre pour chaque athlète les séances faites par rapport au prévu, le
        volume, l'assiduité, la forme, la fatigue et la fraîcheur. Au-dessus,
        une courte liste de ce qui mérite un regard aujourd'hui&nbsp;: une
        douleur signalée après une séance, avec où et à quel point&nbsp;; aucune
        activité depuis plusieurs jours&nbsp;; des messages non lus.
      </p>
      <p>
        Ajoutez des alertes sur les métriques qui comptent pour vous, comme une
        fréquence cardiaque au repos qui monte. Puis n'ouvrez que les athlètes
        de cette liste. La plupart des lundis, ce sont trois ou quatre personnes
        sur vingt.
      </p>
      <h2>Demander plutôt que deviner</h2>
      <p>
        Les chiffres disent ce qui s'est passé, pas comment c'était vécu. Un
        court questionnaire envoyé chaque semaine (fatigue, sommeil, stress,
        bilan de la semaine) attrape ce qu'aucune montre n'enregistre&nbsp;: un
        nouveau travail, un enfant malade, un genou qui fait mal en descente.
        Construisez-le une fois depuis un modèle, envoyez-le chaque semaine
        depuis son calendrier, et lisez les réponses à côté de l'entraînement.{' '}
        <Link href="/fr/features/athlete-questionnaires">
          Comment fonctionnent les questionnaires
        </Link>
        .
      </p>
      <h2>Lire neuf jours en trente secondes</h2>
      <p>
        Quand vous ouvrez un athlète que vous n'avez pas regardé depuis un
        moment, demandez un résumé&nbsp;: ce qui va bien, ce qui a besoin de
        vous, ce que vous pourriez faire. Il lit ses séances, ses réponses et
        ses commentaires depuis votre dernier passage. Sous un commentaire, vous
        pouvez obtenir un brouillon de réponse qui part de ses mots. Vous le
        modifiez et vous l'envoyez&nbsp;: rien n'est jamais envoyé à votre
        place. Ces aides coach sont incluses dans les offres Coach&nbsp;;{' '}
        <Link href="/fr/features/ai-coach">
          ce qu'elles lisent et ne font jamais
        </Link>
        .
      </p>
      <h2>Planifier une fois pour plusieurs athlètes</h2>
      <p>
        Vingt athlètes ont rarement besoin de vingt semaines différentes.
        Écrivez une séance ou une semaine une fois, en pourcentage du seuil, de
        la VMA ou de la FTP, puis copiez-la à plusieurs athlètes&nbsp;: chacun
        la reçoit dans ses propres zones, et vous voyez qui n'a pas de seuil
        avant qu'elle n'arrive. Si vous écrivez vos semaines dans une note ou un
        tableur, collez le texte ou une capture sur le calendrier et vérifiez
        les séances qu'il construit.
      </p>
      <p>
        Les séances partent sur les montres Garmin, COROS ou Suunto des
        athlètes. Vous ne répondez plus à «&nbsp;c'était quelle allure
        déjà&nbsp;?&nbsp;» le samedi matin.
      </p>
      <h2>Vendredi&nbsp;: boucler la semaine</h2>
      <p>
        Quinze minutes le vendredi&nbsp;: répondez aux commentaires de séance
        encore ouverts, gardez en note coach ce qu'un athlète a dit en passant,
        et vérifiez que la semaine suivante est planifiée pour tout le monde. Le
        lundi, la vue d'ensemble repart d'une liste propre.
      </p>
      <h2>Ce que ça coûte</h2>
      <p>
        Vos athlètes ne paient rien. Vous coachez {p.free} athlètes
        gratuitement. Coach coûte {p.coachYear} par an jusqu'à {p.coach}{' '}
        athlètes, Coach Pro {p.coachProYear} par an sans limite d'athlètes, et
        la première offre Coach ne prélève rien pendant {p.days} jours. Un prix
        fixe, jamais par athlète&nbsp;: détails sur la{' '}
        <Link href="/fr/coaches">page coachs</Link>, et{' '}
        <Link href="/fr/compare/coach-pricing">
          ce que coûtent les autres logiciels pour le même effectif
        </Link>
        .
      </p>
    </div>
  );
}
