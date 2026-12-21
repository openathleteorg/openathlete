import type { BlogPost } from '../types';
import { ContentDe } from './de';
import { ContentEn } from './en';
import { ContentEs } from './es';
import { ContentFr } from './fr';
import { ContentIt } from './it';
import { ContentNl } from './nl';
import { ContentPl } from './pl';
import { ContentPtBr } from './pt-br';

export const articleClubVmaGroups: BlogPost = {
  metadata: {
    slug: 'club-vma-session-paces-by-group',
    title: {
      en: 'One VMA session for a whole club: paces for every group',
      fr: 'Une séance VMA pour tout le club : les allures de chaque groupe',
      es: 'Una sesión de VAM para todo un club: ritmos para cada grupo',
      it: 'Una seduta di VAM per tutto il club: andature per ogni gruppo',
      'pt-br': 'Um treino de VAM para o clube todo: ritmos para cada grupo',
      de: 'Eine VMA-Einheit für den ganzen Verein: Tempo für jede Gruppe',
      pl: 'Jeden trening VMA dla całego klubu: tempa dla każdej grupy',
      nl: 'Eén VMA-training voor de hele club: tempo’s per groep',
    },
    description: {
      en: 'How to run one track session for 30 runners with VMAs from 12 to 18 km/h: groups by VMA, reps on time instead of distance, and paces on every watch.',
      fr: 'Une séance de piste pour 30 coureurs de 12 à 18 km/h de VMA : groupes de VMA, fractions au temps plutôt qu’à la distance, et allures sur chaque montre.',
      es: 'Cómo llevar una sesión de pista para 30 corredores con VAM de 12 a 18 km/h: grupos por VAM, series por tiempo y no por distancia, y ritmos en cada reloj.',
      it: 'Come gestire una seduta in pista per 30 podisti con VAM da 12 a 18 km/h: gruppi per VAM, ripetute a tempo invece che a distanza e andature su ogni orologio.',
      'pt-br':
        'Como fazer um treino de pista para 30 corredores com VAMs de 12 a 18 km/h: grupos por VAM, tiros por tempo em vez de distância e o ritmo em cada relógio.',
      de: 'Eine Bahneinheit für 30 Läufer mit VMAs von 12 bis 18 km/h: Gruppen nach VMA, Wiederholungen nach Zeit statt Strecke und das Tempo auf jeder Uhr.',
      pl: 'Jak poprowadzić jeden trening na bieżni dla 30 biegaczy z VMA od 12 do 18 km/h: grupy według VMA, odcinki na czas zamiast dystansu i tempa na zegarku.',
      nl: 'Eén baantraining voor 30 lopers met VMA’s van 12 tot 18 km/u: groepen op VMA, herhalingen op tijd in plaats van afstand, en tempo’s op elk horloge.',
    },
    excerpt: {
      en: 'Write the session once in % of VMA, split the club into VMA groups, run reps on time so everyone starts together, and send each runner their own pace.',
      fr: 'Écrire la séance une fois en % de VMA, répartir le club en groupes de VMA, courir au temps pour partir ensemble, et envoyer à chacun sa propre allure.',
      es: 'Escribe la sesión una vez en % de VAM, divide el club en grupos de VAM, corre series por tiempo para que todos salgan juntos y envía a cada corredor su propio ritmo.',
      it: 'Scrivi la seduta una volta in % di VAM, dividi il club in gruppi di VAM, corri le ripetute a tempo perché tutti partano insieme e invia a ogni podista la sua andatura.',
      'pt-br':
        'Escreva o treino uma vez em % da VAM, divida o clube em grupos de VAM, faça os tiros por tempo para todos largarem juntos e envie a cada um o próprio ritmo.',
      de: 'Schreib die Einheit einmal in % der VMA, teil den Verein in VMA-Gruppen, lauf die Wiederholungen nach Zeit, damit alle zusammen starten, und schick jedem sein Tempo.',
      pl: 'Napisz trening raz w % VMA, podziel klub na grupy VMA, biegaj odcinki na czas, by wszyscy startowali razem, i wyślij każdemu biegaczowi jego tempo.',
      nl: 'Schrijf de training één keer in % van de VMA, verdeel de club in VMA-groepen, loop herhalingen op tijd zodat iedereen samen start, en stuur elke loper zijn eigen tempo.',
    },
    author: {
      name: 'OpenAthlete Team',
      email: 'contact@openathlete.org',
    },
    publishedAt: '2026-12-18',
    tags: ['Clubs', 'VMA', 'Interval training', 'Track'],
    readingTime: 4,
  },
  ContentEn,
  ContentFr,
  ContentEs,
  ContentIt,
  ContentPtBr,
  ContentDe,
  ContentPl,
  ContentNl,
};
