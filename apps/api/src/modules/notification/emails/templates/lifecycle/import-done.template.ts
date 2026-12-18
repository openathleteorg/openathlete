import type { EmailLanguage } from '@openathlete/shared';

import {
  button,
  heading,
  note,
  paragraph,
  signature,
  stats,
} from '../../core/blocks';
import {
  formatDuration,
  formatKm,
  formatMonthYear,
  formatNumber,
  polishPlural,
} from '../../core/format';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

const translations = {
  FR: {
    subject: (n: string, one: boolean) =>
      one ? '1 séance importée' : `${n} séances importées`,
    preview: 'Vos quatre dernières semaines en chiffres.',
    arrived: (provider: string, n: string, since: string) =>
      `Votre historique ${provider} est arrivé : ${n} depuis ${since}.`,
    sessions: (n: string, one: boolean) => (one ? '1 séance' : `${n} séances`),
    lastWeeks: 'Vos quatre dernières semaines :',
    labels: ['Séances', 'Distance', 'Durée'],
    race: (race: string, days: number) =>
      days === 1
        ? `Votre prochaine course, ${race}, c'est demain. Bonne course !`
        : `Votre prochaine course, ${race}, est dans ${days} jours. Le calendrier la compte déjà.`,
    raceButton: 'Ouvrir mon calendrier',
    noRace:
      "Étape suivante : ajoutez votre prochaine course dans le calendrier. OpenAthlete compte les semaines qui restent, et vous pouvez construire votre plan jusqu'au jour J.",
    noRaceButton: 'Ajouter ma course',
    heartRate: (n: string, v: number) =>
      `Il manque votre fréquence cardiaque max pour calculer votre charge et votre forme. D'après ${n} séances avec fréquence cardiaque, elle est autour de ${v} bpm.`,
    heartRateLink: 'Confirmer ma FC max',
  },
  EN: {
    subject: (n: string, one: boolean) =>
      one ? '1 session imported' : `${n} sessions imported`,
    preview: 'Your last four weeks in figures.',
    arrived: (provider: string, n: string, since: string) =>
      `Your ${provider} history is in: ${n} since ${since}.`,
    sessions: (n: string, one: boolean) =>
      one ? '1 session' : `${n} sessions`,
    lastWeeks: 'Your last four weeks:',
    labels: ['Sessions', 'Distance', 'Time'],
    race: (race: string, days: number) =>
      days === 1
        ? `Your next race, ${race}, is tomorrow. Have a good one!`
        : `Your next race, ${race}, is ${days} days away. The calendar already counts down to it.`,
    raceButton: 'Open my calendar',
    noRace:
      'Next step: add your next race to the calendar. OpenAthlete counts the weeks left, and you can build your plan up to race day.',
    noRaceButton: 'Add my race',
    heartRate: (n: string, v: number) =>
      `Your max heart rate is missing to work out your training load and form. From ${n} sessions with heart rate, it is around ${v} bpm.`,
    heartRateLink: 'Confirm my max heart rate',
  },
  IT: {
    subject: (n: string, one: boolean) =>
      one ? '1 sessione importata' : `${n} sessioni importate`,
    preview: 'Le tue ultime quattro settimane in cifre.',
    arrived: (provider: string, n: string, since: string) =>
      `Il tuo storico ${provider} è arrivato: ${n} da ${since}.`,
    sessions: (n: string, one: boolean) =>
      one ? '1 sessione' : `${n} sessioni`,
    lastWeeks: 'Le tue ultime quattro settimane:',
    labels: ['Sessioni', 'Distanza', 'Durata'],
    race: (race: string, days: number) =>
      days === 1
        ? `La tua prossima gara, ${race}, è domani. Buona gara!`
        : `La tua prossima gara, ${race}, è tra ${days} giorni. Il calendario la conta già.`,
    raceButton: 'Apri il mio calendario',
    noRace:
      'Prossimo passo: aggiungi la tua prossima gara al calendario. OpenAthlete conta le settimane che mancano e puoi costruire il tuo piano fino al giorno della gara.',
    noRaceButton: 'Aggiungi la mia gara',
    heartRate: (n: string, v: number) =>
      `Manca la tua frequenza cardiaca massima per calcolare carico e forma. In base a ${n} sessioni con frequenza cardiaca, è intorno a ${v} bpm.`,
    heartRateLink: 'Conferma la mia FC max',
  },
  ES: {
    subject: (n: string, one: boolean) =>
      one ? '1 sesión importada' : `${n} sesiones importadas`,
    preview: 'Tus últimas cuatro semanas en cifras.',
    arrived: (provider: string, n: string, since: string) =>
      `Ya llegó tu historial de ${provider}: ${n} desde ${since}.`,
    sessions: (n: string, one: boolean) => (one ? '1 sesión' : `${n} sesiones`),
    lastWeeks: 'Tus últimas cuatro semanas:',
    labels: ['Sesiones', 'Distancia', 'Tiempo'],
    race: (race: string, days: number) =>
      days === 1
        ? `Tu próxima carrera, ${race}, es mañana. ¡Buena carrera!`
        : `Tu próxima carrera, ${race}, es dentro de ${days} días. El calendario ya lleva la cuenta.`,
    raceButton: 'Abrir mi calendario',
    noRace:
      'Siguiente paso: añade tu próxima carrera al calendario. OpenAthlete cuenta las semanas que faltan y puedes preparar tu plan hasta el día de la carrera.',
    noRaceButton: 'Añadir mi carrera',
    heartRate: (n: string, v: number) =>
      `Falta tu frecuencia cardíaca máxima para calcular tu carga y tu forma. Según ${n} sesiones con frecuencia cardíaca, ronda las ${v} ppm.`,
    heartRateLink: 'Confirmar mi FC máx',
  },
  PT_BR: {
    subject: (n: string, one: boolean) =>
      one ? '1 treino importado' : `${n} treinos importados`,
    preview: 'Suas últimas quatro semanas em números.',
    arrived: (provider: string, n: string, since: string) =>
      `Seu histórico do ${provider} chegou: ${n} desde ${since}.`,
    sessions: (n: string, one: boolean) => (one ? '1 treino' : `${n} treinos`),
    lastWeeks: 'Suas últimas quatro semanas:',
    labels: ['Treinos', 'Distância', 'Tempo'],
    race: (race: string, days: number) =>
      days === 1
        ? `Sua próxima prova, ${race}, é amanhã. Boa prova!`
        : `Sua próxima prova, ${race}, é daqui a ${days} dias. O calendário já faz a contagem.`,
    raceButton: 'Abrir meu calendário',
    noRace:
      'Próximo passo: adicione sua próxima prova ao calendário. O OpenAthlete conta as semanas que faltam e você pode montar seu plano até o dia da prova.',
    noRaceButton: 'Adicionar minha prova',
    heartRate: (n: string, v: number) =>
      `Falta sua frequência cardíaca máxima para calcular sua carga e sua forma. Com base em ${n} treinos com frequência cardíaca, ela fica em torno de ${v} bpm.`,
    heartRateLink: 'Confirmar minha FC máx',
  },
  DE: {
    subject: (n: string, one: boolean) =>
      one ? '1 Aktivität importiert' : `${n} Aktivitäten importiert`,
    preview: 'Deine letzten vier Wochen in Zahlen.',
    arrived: (provider: string, n: string, since: string) =>
      `Dein ${provider}-Verlauf ist da: ${n} seit ${since}.`,
    sessions: (n: string, one: boolean) =>
      one ? '1 Aktivität' : `${n} Aktivitäten`,
    lastWeeks: 'Deine letzten vier Wochen:',
    labels: ['Aktivitäten', 'Distanz', 'Zeit'],
    race: (race: string, days: number) =>
      days === 1
        ? `Dein nächster Wettkampf, ${race}, ist morgen. Viel Erfolg!`
        : `Dein nächster Wettkampf, ${race}, ist in ${days} Tagen. Der Kalender zählt schon die Tage.`,
    raceButton: 'Kalender öffnen',
    noRace:
      'Nächster Schritt: Trag deinen nächsten Wettkampf in den Kalender ein. OpenAthlete zählt die verbleibenden Wochen, und du kannst deinen Plan bis zum Wettkampftag aufbauen.',
    noRaceButton: 'Wettkampf hinzufügen',
    heartRate: (n: string, v: number) =>
      `Für Belastung und Form fehlt deine maximale Herzfrequenz. Nach ${n} Einheiten mit Herzfrequenz liegt sie bei etwa ${v} bpm.`,
    heartRateLink: 'Maximale Herzfrequenz bestätigen',
  },
  PL: {
    subject: (n: string, one: boolean) =>
      one
        ? 'Zaimportowano 1 trening'
        : `Zaimportowano ${n} ${polishPlural(n, 'trening', 'treningi', 'treningów')}`,
    preview: 'Twoje ostatnie cztery tygodnie w liczbach.',
    arrived: (provider: string, n: string, since: string) =>
      `Twoja historia z ${provider} już jest: ${n} (od: ${since}).`,
    sessions: (n: string, one: boolean) =>
      one
        ? '1 trening'
        : `${n} ${polishPlural(n, 'trening', 'treningi', 'treningów')}`,
    lastWeeks: 'Twoje ostatnie cztery tygodnie:',
    labels: ['Treningi', 'Dystans', 'Czas'],
    race: (race: string, days: number) =>
      days === 1
        ? `Twój najbliższy start, ${race}, jest już jutro. Powodzenia!`
        : `Twój najbliższy start, ${race}, za ${days} dni. Kalendarz już odlicza.`,
    raceButton: 'Otwórz kalendarz',
    noRace:
      'Następny krok: dodaj swój najbliższy start do kalendarza. OpenAthlete policzy pozostałe tygodnie, a Ty zbudujesz plan aż do dnia zawodów.',
    noRaceButton: 'Dodaj start',
    heartRate: (n: string, v: number) =>
      `Do obliczenia obciążenia i formy brakuje Twojego tętna maksymalnego. Według ${n} treningów z tętnem wynosi ono około ${v} bpm.`,
    heartRateLink: 'Potwierdź tętno maksymalne',
  },
  NL: {
    subject: (n: string, one: boolean) =>
      one ? '1 training geïmporteerd' : `${n} trainingen geïmporteerd`,
    preview: 'Je laatste vier weken in cijfers.',
    arrived: (provider: string, n: string, since: string) =>
      `Je ${provider}-geschiedenis is binnen: ${n} sinds ${since}.`,
    sessions: (n: string, one: boolean) =>
      one ? '1 training' : `${n} trainingen`,
    lastWeeks: 'Je laatste vier weken:',
    labels: ['Trainingen', 'Afstand', 'Tijd'],
    race: (race: string, days: number) =>
      days === 1
        ? `Je volgende wedstrijd, ${race}, is morgen. Succes!`
        : `Je volgende wedstrijd, ${race}, is over ${days} dagen. De agenda telt al af.`,
    raceButton: 'Mijn agenda openen',
    noRace:
      'Volgende stap: zet je volgende wedstrijd in de agenda. OpenAthlete telt de resterende weken, en jij bouwt je plan op tot de wedstrijddag.',
    noRaceButton: 'Wedstrijd toevoegen',
    heartRate: (n: string, v: number) =>
      `Je maximale hartslag ontbreekt om je belasting en vorm te berekenen. Volgens ${n} trainingen met hartslag ligt die rond ${v} bpm.`,
    heartRateLink: 'Mijn maximale hartslag bevestigen',
  },
} satisfies Record<EmailLanguage, unknown>;

export function buildImportDoneEmail(
  props: LifecycleEmailProps & {
    provider: string;
    total: number;
    firstActivityAt: Date;
    lastFourWeeks: { count: number; distance: number; movingTime: number };
    nextRace: { name: string; daysLeft: number } | null;
    calendarUrl: string;
    /**
     * The max heart rate the sessions show, for an athlete without one:
     * confirmed in the app, never set from here
     */
    heartRate?: { hrMax: number; sessions: number; url: string } | null;
  },
): LifecycleEmail {
  const { language } = props;
  const t = translations[language];
  const total = formatNumber(language, props.total);
  const subject = t.subject(total, props.total === 1);
  const weeks = props.lastFourWeeks;

  return {
    subject,
    ...renderEmail({
      language,
      title: subject,
      preview: t.preview,
      footer: props.footer,
      blocks: [
        heading(subject),
        paragraph(greeting(language, props.name)),
        paragraph(
          t.arrived(
            props.provider,
            t.sessions(total, props.total === 1),
            formatMonthYear(language, props.firstActivityAt),
          ),
        ),
        ...(weeks.count > 0
          ? [
              paragraph(t.lastWeeks),
              stats([
                {
                  label: t.labels[0],
                  value: formatNumber(language, weeks.count),
                },
                {
                  label: t.labels[1],
                  value: formatKm(language, weeks.distance),
                },
                {
                  label: t.labels[2],
                  value: formatDuration(language, weeks.movingTime),
                },
              ]),
            ]
          : []),
        ...(props.nextRace
          ? [
              paragraph(t.race(props.nextRace.name, props.nextRace.daysLeft)),
              button({ href: props.calendarUrl, label: t.raceButton }),
            ]
          : [
              paragraph(t.noRace),
              button({ href: props.calendarUrl, label: t.noRaceButton }),
            ]),
        ...(props.heartRate
          ? [
              paragraph(
                t.heartRate(
                  formatNumber(language, props.heartRate.sessions),
                  props.heartRate.hrMax,
                ),
              ),
              note({ href: props.heartRate.url, label: t.heartRateLink }),
            ]
          : []),
        signature(props.signature),
      ],
    }),
  };
}
