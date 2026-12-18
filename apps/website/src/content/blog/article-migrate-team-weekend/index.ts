import type { BlogPost } from '../types';
import { ContentDe } from './de';
import { ContentEn } from './en';
import { ContentEs } from './es';
import { ContentFr } from './fr';
import { ContentIt } from './it';
import { ContentNl } from './nl';
import { ContentPl } from './pl';
import { ContentPtBr } from './pt-br';

export const articleMigrateTeamWeekend: BlogPost = {
  metadata: {
    slug: 'migrate-coaching-team-in-a-weekend',
    title: {
      en: 'Moving 20 athletes in a weekend',
      fr: 'Migrer 20 athlètes en un week-end',
      es: 'Mudar a 20 atletas en un fin de semana',
      it: 'Trasferire 20 atleti in un fine settimana',
      'pt-br': 'Migrar 20 atletas em um fim de semana',
      de: '20 Athleten an einem Wochenende umziehen',
      pl: 'Przenieść 20 zawodników w jeden weekend',
      nl: '20 atleten verhuizen in één weekend',
    },
    description: {
      en: 'A two-day plan for a coach changing tools with a whole team: library, invitations, watches and calendars, without anyone missing a session.',
      fr: 'Le plan en deux jours d’un coach qui change d’outil avec toute son équipe : bibliothèque, invitations, montres et calendriers, sans séance manquée.',
      es: 'Un plan en dos días para cambiar de herramienta con todo tu equipo: biblioteca, invitaciones, relojes y calendarios, sin que nadie pierda una sesión.',
      it: 'Un piano in due giorni per cambiare strumento con tutta la squadra: libreria, inviti, orologi e calendari, senza che nessuno salti una seduta.',
      'pt-br':
        'Um plano em dois dias para trocar de ferramenta com toda a equipe: biblioteca, convites, relógios e calendários, sem ninguém perder um treino.',
      de: 'Ein Zwei-Tage-Plan für Coaches, die mit dem ganzen Team das Tool wechseln: Bibliothek, Einladungen, Uhren und Kalender, ohne verpasste Einheit.',
      pl: 'Dwudniowy plan dla trenera, który zmienia narzędzie z całym zespołem: biblioteka, zaproszenia, zegarki i kalendarze, bez opuszczonego treningu.',
      nl: 'Een plan in twee dagen voor een coach die met zijn hele team van tool wisselt: bibliotheek, uitnodigingen, horloges en kalenders, zonder gemiste training.',
    },
    excerpt: {
      en: 'Saturday the library and invitations, Sunday the calendars: how to bring 20 athletes to OpenAthlete without interrupting their training.',
      fr: 'Samedi la bibliothèque et les invitations, dimanche les calendriers : comment amener 20 athlètes sur OpenAthlete sans interrompre leur entraînement.',
      es: 'El sábado la biblioteca y las invitaciones, el domingo los calendarios: cómo llevar a 20 atletas a OpenAthlete sin interrumpir su entrenamiento.',
      it: 'Sabato libreria e inviti, domenica i calendari: come portare 20 atleti su OpenAthlete senza interrompere il loro allenamento.',
      'pt-br':
        'Sábado a biblioteca e os convites, domingo os calendários: como levar 20 atletas para o OpenAthlete sem interromper o treino deles.',
      de: 'Samstag Bibliothek und Einladungen, Sonntag die Kalender: So holst du 20 Athleten zu OpenAthlete, ohne ihr Training zu unterbrechen.',
      pl: 'W sobotę biblioteka i zaproszenia, w niedzielę kalendarze: jak przenieść 20 zawodników do OpenAthlete bez przerywania ich treningu.',
      nl: 'Zaterdag de bibliotheek en uitnodigingen, zondag de kalenders: zo breng je 20 atleten naar OpenAthlete zonder hun training te onderbreken.',
    },
    author: {
      name: 'OpenAthlete Team',
      email: 'contact@openathlete.org',
    },
    publishedAt: '2026-12-11',
    tags: ['Coaching software', 'Migration', 'TrainingPeaks', 'Nolio'],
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
