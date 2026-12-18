import { type EmailLanguage, formZone } from '@openathlete/shared';

import {
  Block,
  button,
  facts,
  heading,
  note,
  paragraph,
  signature,
  stats,
  subheading,
} from '../../core/blocks';
import {
  capitalize,
  formatDuration,
  formatKm,
  formatNumber,
  formatWeekday,
  polishPlural,
} from '../../core/format';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';
import { SupporterLine, supporterBar } from './supporter-bar';

type FormStatus = 'fatigue' | 'balanced' | 'fresh';
type Trend = 'up' | 'down' | 'stable';

// Form words are the app's (apps/web/messages: form_*, fitness_ctl,
// fatigue_atl, garmin_attribution_insights), so the email reads like it
const translations = {
  FR: {
    subject: (figure: string) => `Ta semaine : ${figure}`,
    plannedFigure: (done: number, planned: number) =>
      `${done} ${done > 1 ? 'séances' : 'séance'} sur ${planned} ${planned > 1 ? 'prévues' : 'prévue'}`,
    sessions: (n: number) => (n === 1 ? '1 séance' : `${n} séances`),
    elevation: (m: string) => `${m} m D+`,
    rest: 'une semaine de repos',
    preview: 'La semaine passée, ta forme, et ce qui vient.',
    title: 'Ta semaine',
    past: 'La semaine passée',
    labels: {
      sessions: 'Séances',
      time: 'Durée',
      distance: 'Distance',
      elevation: 'Dénivelé',
    },
    doneOf: (done: string, planned: string) => `${done} sur ${planned}`,
    nothingDone: 'Aucune séance enregistrée la semaine passée.',
    load: (trimp: string) => `Charge : ${trimp} TRIMP.`,
    more: (pct: string) => `${pct}\u00a0% de plus que la semaine d'avant.`,
    less: (pct: string) => `${pct}\u00a0% de moins que la semaine d'avant.`,
    same: 'Autant que la semaine d’avant, à peu de chose près.',
    timeMore: (pct: string) =>
      `${pct}\u00a0% de temps d’entraînement en plus que la semaine d'avant.`,
    timeLess: (pct: string) =>
      `${pct}\u00a0% de temps d’entraînement en moins que la semaine d'avant.`,
    form: 'Ta forme',
    fitness: 'Forme (CTL)',
    fatigue: 'Fatigue (ATL)',
    status: {
      fatigue: 'Fatigue élevée',
      balanced: 'Équilibre',
      fresh: 'Très frais',
    },
    tsb: (status: string, tsb: string) =>
      `${status} : fraîcheur (TSB) à ${tsb}.`,
    trend: {
      up: 'Fatigue en hausse : la semaine a été chargée.',
      down: 'Fatigue en baisse : la semaine a été plus légère.',
      stable: 'Fatigue stable par rapport à la semaine d’avant.',
    },
    next: 'La semaine qui vient',
    nothingPlanned: 'Rien de prévu pour l’instant.',
    race: (name: string, days: number) =>
      days === 1
        ? `Prochaine course : ${name}, demain.`
        : `Prochaine course : ${name}, dans ${days} jours.`,
    see: 'Voir ma semaine',
    plan: 'Planifie ta semaine',
    garmin: "Analyses issues en partie de données d'appareils Garmin.",
    news: {
      recordsTitle: 'Tes records de la semaine',
      sport: { RUN: 'Course à pied', RIDE: 'Vélo', SWIM: 'Natation' },
      half: 'Semi-marathon',
      marathon: 'Marathon',
      power: (d: string) => `Puissance sur ${d}`,
      before: (v: string) => `avant : ${v}`,
      seeActivity: 'Voir la séance',
      moreRecords: (n: number) =>
        n === 1 ? 'Et 1 autre record.' : `Et ${n} autres records.`,
      allRecords: 'Voir tous mes records',
      recordSubject: (label: string, value: string) =>
        `Record battu : ${label} – ${value}`,
      recordsSubject: (n: number) => `${n} records battus`,
      streakTitle: 'Ta série',
      streak: (n: number) =>
        `${n} semaines d’affilée avec au moins une séance.`,
      milestone: (n: number) =>
        `${n} semaines d’affilée avec au moins une séance : un cap de plus.`,
      streakSubject: (n: number) => `${n} semaines d’affilée`,
      statistics: 'Voir mes statistiques',
    },
    review: {
      subject: (year: number, figure: string, last: boolean) =>
        last
          ? `Ton bilan ${year}, jusqu'au 2 janvier · ${figure}`
          : `Ton bilan ${year} et ta semaine : ${figure}`,
      heading: (year: number, last: boolean) =>
        last
          ? `Ton bilan ${year} : encore quelques jours`
          : `Ton bilan ${year} est prêt`,
      counted: (sessions: string) =>
        `${sessions} cette année. Le reste se regarde en une minute : tes heures, tes sports, ton profil d’athlète.`,
      plain:
        'Ton année en une minute : tes heures, tes sports, ton profil d’athlète.',
      until: "Disponible jusqu'au 2 janvier.",
      cta: 'Voir mon bilan',
    },
  },
  EN: {
    subject: (figure: string) => `Your week: ${figure}`,
    plannedFigure: (done: number, planned: number) =>
      `${done} of ${planned} planned ${planned > 1 ? 'sessions' : 'session'}`,
    sessions: (n: number) => (n === 1 ? '1 session' : `${n} sessions`),
    elevation: (m: string) => `${m} m climbed`,
    rest: 'a week of rest',
    preview: 'Last week, your form, and what comes next.',
    title: 'Your week',
    past: 'Last week',
    labels: {
      sessions: 'Sessions',
      time: 'Time',
      distance: 'Distance',
      elevation: 'Elevation',
    },
    doneOf: (done: string, planned: string) => `${done} of ${planned}`,
    nothingDone: 'No session recorded last week.',
    load: (trimp: string) => `Load: ${trimp} TRIMP.`,
    more: (pct: string) => `${pct}% more than the week before.`,
    less: (pct: string) => `${pct}% less than the week before.`,
    same: 'About the same as the week before.',
    timeMore: (pct: string) =>
      `${pct}% more training time than the week before.`,
    timeLess: (pct: string) =>
      `${pct}% less training time than the week before.`,
    form: 'Your form',
    fitness: 'Fitness (CTL)',
    fatigue: 'Fatigue (ATL)',
    status: {
      fatigue: 'High fatigue',
      balanced: 'Balanced',
      fresh: 'Very fresh',
    },
    tsb: (status: string, tsb: string) => `${status}: form (TSB) at ${tsb}.`,
    trend: {
      up: 'Fatigue rising: it was a heavy week.',
      down: 'Fatigue falling: it was a lighter week.',
      stable: 'Fatigue steady compared with the week before.',
    },
    next: 'The week ahead',
    nothingPlanned: 'Nothing planned yet.',
    race: (name: string, days: number) =>
      days === 1
        ? `Next race: ${name}, tomorrow.`
        : `Next race: ${name}, in ${days} days.`,
    see: 'See my week',
    plan: 'Plan your week',
    garmin: 'Insights derived in part from Garmin device-sourced data.',
    news: {
      recordsTitle: 'Your records this week',
      sport: { RUN: 'Running', RIDE: 'Cycling', SWIM: 'Swimming' },
      half: 'Half marathon',
      marathon: 'Marathon',
      power: (d: string) => `${d} power`,
      before: (v: string) => `was ${v}`,
      seeActivity: 'See the session',
      moreRecords: (n: number) =>
        n === 1 ? 'And 1 more record.' : `And ${n} more records.`,
      allRecords: 'See all my records',
      recordSubject: (label: string, value: string) =>
        `New record: ${label} – ${value}`,
      recordsSubject: (n: number) => `${n} new records`,
      streakTitle: 'Your streak',
      streak: (n: number) => `${n} weeks in a row with at least one session.`,
      milestone: (n: number) =>
        `${n} weeks in a row with at least one session: another milestone.`,
      streakSubject: (n: number) => `${n} weeks in a row`,
      statistics: 'See my statistics',
    },
    review: {
      subject: (year: number, figure: string, last: boolean) =>
        last
          ? `Your ${year} in review, until 2 January · ${figure}`
          : `Your ${year} in review and your week: ${figure}`,
      heading: (year: number, last: boolean) =>
        last
          ? `Your ${year} in review: a few days left`
          : `Your ${year} in review is ready`,
      counted: (sessions: string) =>
        `${sessions} this year. The rest is a one-minute story: your hours, your sports, your athlete profile.`,
      plain:
        'Your year in one minute: your hours, your sports, your athlete profile.',
      until: 'Available until 2 January.',
      cta: 'See my year in review',
    },
  },
  IT: {
    subject: (figure: string) => `La tua settimana: ${figure}`,
    plannedFigure: (done: number, planned: number) =>
      `${done} ${done === 1 ? 'sessione' : 'sessioni'} su ${planned} ${planned > 1 ? 'previste' : 'prevista'}`,
    sessions: (n: number) => (n === 1 ? '1 sessione' : `${n} sessioni`),
    elevation: (m: string) => `${m} m D+`,
    rest: 'una settimana di riposo',
    preview: 'La settimana passata, la tua forma, e quello che viene.',
    title: 'La tua settimana',
    past: 'La settimana passata',
    labels: {
      sessions: 'Sessioni',
      time: 'Durata',
      distance: 'Distanza',
      elevation: 'Dislivello',
    },
    doneOf: (done: string, planned: string) => `${done} su ${planned}`,
    nothingDone: 'Nessuna sessione registrata la settimana scorsa.',
    load: (trimp: string) => `Carico: ${trimp} TRIMP.`,
    more: (pct: string) => `Il ${pct}% in più rispetto alla settimana prima.`,
    less: (pct: string) => `Il ${pct}% in meno rispetto alla settimana prima.`,
    same: 'Più o meno come la settimana prima.',
    timeMore: (pct: string) =>
      `Il ${pct}% di tempo di allenamento in più rispetto alla settimana prima.`,
    timeLess: (pct: string) =>
      `Il ${pct}% di tempo di allenamento in meno rispetto alla settimana prima.`,
    form: 'La tua forma',
    fitness: 'Forma (CTL)',
    fatigue: 'Fatica (ATL)',
    status: {
      fatigue: 'Fatica elevata',
      balanced: 'Equilibrio',
      fresh: 'Molto fresco',
    },
    tsb: (status: string, tsb: string) =>
      `${status}: freschezza (TSB) a ${tsb}.`,
    trend: {
      up: 'Fatica in aumento: la settimana è stata intensa.',
      down: 'Fatica in calo: la settimana è stata più leggera.',
      stable: 'Fatica stabile rispetto alla settimana prima.',
    },
    next: 'La settimana che viene',
    nothingPlanned: 'Ancora niente in programma.',
    race: (name: string, days: number) =>
      days === 1
        ? `Prossima gara: ${name}, domani.`
        : `Prossima gara: ${name}, tra ${days} giorni.`,
    see: 'Vedi la mia settimana',
    plan: 'Pianifica la tua settimana',
    garmin: 'Analisi derivate in parte da dati di dispositivi Garmin.',
    news: {
      recordsTitle: 'I tuoi record della settimana',
      sport: { RUN: 'Corsa', RIDE: 'Ciclismo', SWIM: 'Nuoto' },
      half: 'Mezza maratona',
      marathon: 'Maratona',
      power: (d: string) => `Potenza su ${d}`,
      before: (v: string) => `prima: ${v}`,
      seeActivity: 'Vedi la sessione',
      moreRecords: (n: number) =>
        n === 1 ? 'E 1 altro record.' : `E altri ${n} record.`,
      allRecords: 'Vedi tutti i miei record',
      recordSubject: (label: string, value: string) =>
        `Record battuto: ${label} – ${value}`,
      recordsSubject: (n: number) => `${n} record battuti`,
      streakTitle: 'La tua serie',
      streak: (n: number) => `${n} settimane di fila con almeno una sessione.`,
      milestone: (n: number) =>
        `${n} settimane di fila con almeno una sessione: un altro traguardo.`,
      streakSubject: (n: number) => `${n} settimane di fila`,
      statistics: 'Vedi le mie statistiche',
    },
    review: {
      subject: (year: number, figure: string, last: boolean) =>
        last
          ? `Il tuo bilancio ${year}, fino al 2 gennaio · ${figure}`
          : `Il tuo bilancio ${year} e la tua settimana: ${figure}`,
      heading: (year: number, last: boolean) =>
        last
          ? `Il tuo bilancio ${year}: ancora pochi giorni`
          : `Il tuo bilancio ${year} è pronto`,
      counted: (sessions: string) =>
        `${sessions} quest'anno. Il resto si guarda in un minuto: le tue ore, i tuoi sport, il tuo profilo da atleta.`,
      plain:
        'Il tuo anno in un minuto: le tue ore, i tuoi sport, il tuo profilo da atleta.',
      until: 'Disponibile fino al 2 gennaio.',
      cta: 'Guarda il mio bilancio',
    },
  },
  ES: {
    subject: (figure: string) => `Tu semana: ${figure}`,
    plannedFigure: (done: number, planned: number) =>
      `${done} ${done === 1 ? 'sesión' : 'sesiones'} de ${planned} ${planned > 1 ? 'previstas' : 'prevista'}`,
    sessions: (n: number) => (n === 1 ? '1 sesión' : `${n} sesiones`),
    elevation: (m: string) => `${m} m D+`,
    rest: 'una semana de descanso',
    preview: 'La semana pasada, tu forma y lo que viene.',
    title: 'Tu semana',
    past: 'La semana pasada',
    labels: {
      sessions: 'Sesiones',
      time: 'Tiempo',
      distance: 'Distancia',
      elevation: 'Desnivel',
    },
    doneOf: (done: string, planned: string) => `${done} de ${planned}`,
    nothingDone: 'Ninguna sesión registrada la semana pasada.',
    load: (trimp: string) => `Carga: ${trimp} TRIMP.`,
    more: (pct: string) => `Un ${pct}\u00a0% más que la semana anterior.`,
    less: (pct: string) => `Un ${pct}\u00a0% menos que la semana anterior.`,
    same: 'Más o menos como la semana anterior.',
    timeMore: (pct: string) =>
      `Un ${pct}\u00a0% más de tiempo de entrenamiento que la semana anterior.`,
    timeLess: (pct: string) =>
      `Un ${pct}\u00a0% menos de tiempo de entrenamiento que la semana anterior.`,
    form: 'Tu forma',
    fitness: 'Forma física (CTL)',
    fatigue: 'Fatiga (ATL)',
    status: {
      fatigue: 'Fatiga alta',
      balanced: 'Equilibrio',
      fresh: 'Muy fresco',
    },
    tsb: (status: string, tsb: string) =>
      `${status}: frescura (TSB) en ${tsb}.`,
    trend: {
      up: 'Fatiga en aumento: la semana fue exigente.',
      down: 'Fatiga en descenso: la semana fue más ligera.',
      stable: 'Fatiga estable respecto a la semana anterior.',
    },
    next: 'La semana que viene',
    nothingPlanned: 'Nada previsto por ahora.',
    race: (name: string, days: number) =>
      days === 1
        ? `Próxima carrera: ${name}, mañana.`
        : `Próxima carrera: ${name}, dentro de ${days} días.`,
    see: 'Ver mi semana',
    plan: 'Planifica tu semana',
    garmin: 'Análisis derivados en parte de datos de dispositivos Garmin.',
    news: {
      recordsTitle: 'Tus récords de la semana',
      sport: { RUN: 'Carrera', RIDE: 'Ciclismo', SWIM: 'Natación' },
      half: 'Media maratón',
      marathon: 'Maratón',
      power: (d: string) => `Potencia en ${d}`,
      before: (v: string) => `antes: ${v}`,
      seeActivity: 'Ver la sesión',
      moreRecords: (n: number) =>
        n === 1 ? 'Y 1 récord más.' : `Y ${n} récords más.`,
      allRecords: 'Ver todos mis récords',
      recordSubject: (label: string, value: string) =>
        `Récord batido: ${label} – ${value}`,
      recordsSubject: (n: number) => `${n} récords batidos`,
      streakTitle: 'Tu racha',
      streak: (n: number) => `${n} semanas seguidas con al menos una sesión.`,
      milestone: (n: number) =>
        `${n} semanas seguidas con al menos una sesión: un hito más.`,
      streakSubject: (n: number) => `${n} semanas seguidas`,
      statistics: 'Ver mis estadísticas',
    },
    review: {
      subject: (year: number, figure: string, last: boolean) =>
        last
          ? `Tu balance ${year}, hasta el 2 de enero · ${figure}`
          : `Tu balance ${year} y tu semana: ${figure}`,
      heading: (year: number, last: boolean) =>
        last
          ? `Tu balance ${year}: quedan pocos días`
          : `Tu balance ${year} ya está listo`,
      counted: (sessions: string) =>
        `${sessions} este año. El resto se ve en un minuto: tus horas, tus deportes, tu perfil de atleta.`,
      plain:
        'Tu año en un minuto: tus horas, tus deportes, tu perfil de atleta.',
      until: 'Disponible hasta el 2 de enero.',
      cta: 'Ver mi balance',
    },
  },
  PT_BR: {
    subject: (figure: string) => `Sua semana: ${figure}`,
    plannedFigure: (done: number, planned: number) =>
      `${done} de ${planned} ${planned > 1 ? 'treinos previstos' : 'treino previsto'}`,
    sessions: (n: number) => (n === 1 ? '1 treino' : `${n} treinos`),
    elevation: (m: string) => `${m} m de subida`,
    rest: 'uma semana de descanso',
    preview: 'A semana passada, sua forma e o que vem por aí.',
    title: 'Sua semana',
    past: 'A semana passada',
    labels: {
      sessions: 'Treinos',
      time: 'Tempo',
      distance: 'Distância',
      elevation: 'Elevação',
    },
    doneOf: (done: string, planned: string) => `${done} de ${planned}`,
    nothingDone: 'Nenhum treino registrado na semana passada.',
    load: (trimp: string) => `Carga: ${trimp} TRIMP.`,
    more: (pct: string) => `${pct}% a mais que na semana anterior.`,
    less: (pct: string) => `${pct}% a menos que na semana anterior.`,
    same: 'Mais ou menos como na semana anterior.',
    timeMore: (pct: string) =>
      `${pct}% a mais de tempo de treino que na semana anterior.`,
    timeLess: (pct: string) =>
      `${pct}% a menos de tempo de treino que na semana anterior.`,
    form: 'Sua forma',
    fitness: 'Condicionamento (CTL)',
    fatigue: 'Fadiga (ATL)',
    status: {
      fatigue: 'Fadiga alta',
      balanced: 'Equilíbrio',
      fresh: 'Muito descansado',
    },
    tsb: (status: string, tsb: string) => `${status}: forma (TSB) em ${tsb}.`,
    trend: {
      up: 'Fadiga em alta: a semana foi pesada.',
      down: 'Fadiga em queda: a semana foi mais leve.',
      stable: 'Fadiga estável em relação à semana anterior.',
    },
    next: 'A semana que vem',
    nothingPlanned: 'Nada planejado por enquanto.',
    race: (name: string, days: number) =>
      days === 1
        ? `Próxima prova: ${name}, amanhã.`
        : `Próxima prova: ${name}, daqui a ${days} dias.`,
    see: 'Ver minha semana',
    plan: 'Planeje sua semana',
    garmin: 'Análises derivadas em parte de dados de dispositivos Garmin.',
    news: {
      recordsTitle: 'Seus recordes da semana',
      sport: { RUN: 'Corrida', RIDE: 'Ciclismo', SWIM: 'Natação' },
      half: 'Meia maratona',
      marathon: 'Maratona',
      power: (d: string) => `Potência em ${d}`,
      before: (v: string) => `antes: ${v}`,
      seeActivity: 'Ver o treino',
      moreRecords: (n: number) =>
        n === 1 ? 'E mais 1 recorde.' : `E mais ${n} recordes.`,
      allRecords: 'Ver todos os meus recordes',
      recordSubject: (label: string, value: string) =>
        `Recorde batido: ${label} – ${value}`,
      recordsSubject: (n: number) => `${n} recordes batidos`,
      streakTitle: 'Sua sequência',
      streak: (n: number) => `${n} semanas seguidas com pelo menos um treino.`,
      milestone: (n: number) =>
        `${n} semanas seguidas com pelo menos um treino: mais um marco.`,
      streakSubject: (n: number) => `${n} semanas seguidas`,
      statistics: 'Ver minhas estatísticas',
    },
    review: {
      subject: (year: number, figure: string, last: boolean) =>
        last
          ? `Seu balanço ${year}, até 2 de janeiro · ${figure}`
          : `Seu balanço ${year} e sua semana: ${figure}`,
      heading: (year: number, last: boolean) =>
        last
          ? `Seu balanço ${year}: faltam poucos dias`
          : `Seu balanço ${year} está pronto`,
      counted: (sessions: string) =>
        `${sessions} este ano. O resto você vê em um minuto: suas horas, seus esportes, seu perfil de atleta.`,
      plain:
        'Seu ano em um minuto: suas horas, seus esportes, seu perfil de atleta.',
      until: 'Disponível até 2 de janeiro.',
      cta: 'Ver meu balanço',
    },
  },
  DE: {
    subject: (figure: string) => `Deine Woche: ${figure}`,
    plannedFigure: (done: number, planned: number) =>
      `${done} von ${planned} geplanten ${planned > 1 ? 'Einheiten' : 'Einheit'}`,
    sessions: (n: number) => (n === 1 ? '1 Einheit' : `${n} Einheiten`),
    elevation: (m: string) => `${m} Hm`,
    rest: 'eine Woche Pause',
    preview: 'Die letzte Woche, deine Form und was kommt.',
    title: 'Deine Woche',
    past: 'Die letzte Woche',
    labels: {
      sessions: 'Einheiten',
      time: 'Zeit',
      distance: 'Distanz',
      elevation: 'Höhenmeter',
    },
    doneOf: (done: string, planned: string) => `${done} von ${planned}`,
    nothingDone: 'Letzte Woche wurde keine Einheit aufgezeichnet.',
    load: (trimp: string) => `Belastung: ${trimp} TRIMP.`,
    more: (pct: string) => `${pct}\u00a0% mehr als in der Woche davor.`,
    less: (pct: string) => `${pct}\u00a0% weniger als in der Woche davor.`,
    same: 'Ungefähr so viel wie in der Woche davor.',
    timeMore: (pct: string) =>
      `${pct}\u00a0% mehr Trainingszeit als in der Woche davor.`,
    timeLess: (pct: string) =>
      `${pct}\u00a0% weniger Trainingszeit als in der Woche davor.`,
    form: 'Deine Form',
    fitness: 'Fitness (CTL)',
    fatigue: 'Ermüdung (ATL)',
    status: {
      fatigue: 'Hohe Ermüdung',
      balanced: 'Ausgeglichen',
      fresh: 'Sehr frisch',
    },
    tsb: (status: string, tsb: string) =>
      `${status}: Frische (TSB) bei ${tsb}.`,
    trend: {
      up: 'Ermüdung steigt: Die Woche war anstrengend.',
      down: 'Ermüdung sinkt: Die Woche war leichter.',
      stable: 'Ermüdung stabil im Vergleich zur Woche davor.',
    },
    next: 'Die kommende Woche',
    nothingPlanned: 'Noch nichts geplant.',
    race: (name: string, days: number) =>
      days === 1
        ? `Nächster Wettkampf: ${name}, morgen.`
        : `Nächster Wettkampf: ${name}, in ${days} Tagen.`,
    see: 'Meine Woche ansehen',
    plan: 'Plane deine Woche',
    garmin: 'Erkenntnisse teilweise aus Daten von Garmin-Geräten abgeleitet.',
    news: {
      recordsTitle: 'Deine Rekorde der Woche',
      sport: { RUN: 'Laufen', RIDE: 'Radfahren', SWIM: 'Schwimmen' },
      half: 'Halbmarathon',
      marathon: 'Marathon',
      power: (d: string) => `Leistung über ${d}`,
      before: (v: string) => `vorher: ${v}`,
      seeActivity: 'Einheit ansehen',
      moreRecords: (n: number) =>
        n === 1 ? 'Und 1 weiterer Rekord.' : `Und ${n} weitere Rekorde.`,
      allRecords: 'Alle meine Rekorde ansehen',
      recordSubject: (label: string, value: string) =>
        `Neuer Rekord: ${label} – ${value}`,
      recordsSubject: (n: number) => `${n} neue Rekorde`,
      streakTitle: 'Deine Serie',
      streak: (n: number) =>
        `${n} Wochen in Folge mit mindestens einer Einheit.`,
      milestone: (n: number) =>
        `${n} Wochen in Folge mit mindestens einer Einheit: ein weiterer Meilenstein.`,
      streakSubject: (n: number) => `${n} Wochen in Folge`,
      statistics: 'Meine Statistiken ansehen',
    },
    review: {
      subject: (year: number, figure: string, last: boolean) =>
        last
          ? `Dein Jahresrückblick ${year}, bis 2. Januar · ${figure}`
          : `Dein Jahresrückblick ${year} und deine Woche: ${figure}`,
      heading: (year: number, last: boolean) =>
        last
          ? `Dein Jahresrückblick ${year}: noch ein paar Tage`
          : `Dein Jahresrückblick ${year} ist da`,
      counted: (sessions: string) =>
        `${sessions} in diesem Jahr. Der Rest dauert eine Minute: deine Stunden, deine Sportarten, dein Athletenprofil.`,
      plain:
        'Dein Jahr in einer Minute: deine Stunden, deine Sportarten, dein Athletenprofil.',
      until: 'Verfügbar bis zum 2. Januar.',
      cta: 'Meinen Rückblick ansehen',
    },
  },
  PL: {
    subject: (figure: string) => `Twój tydzień: ${figure}`,
    plannedFigure: (done: number, planned: number) =>
      `${done} z ${planned} ${planned > 1 ? 'zaplanowanych treningów' : 'zaplanowanego treningu'}`,
    sessions: (n: number) =>
      `${n} ${polishPlural(n, 'trening', 'treningi', 'treningów')}`,
    elevation: (m: string) => `${m} m przewyższenia`,
    rest: 'tydzień odpoczynku',
    preview: 'Miniony tydzień, Twoja forma i to, co przed Tobą.',
    title: 'Twój tydzień',
    past: 'Miniony tydzień',
    labels: {
      sessions: 'Treningi',
      time: 'Czas',
      distance: 'Dystans',
      elevation: 'Przewyższenie',
    },
    doneOf: (done: string, planned: string) => `${done} z ${planned}`,
    nothingDone: 'W zeszłym tygodniu nie zarejestrowano żadnego treningu.',
    load: (trimp: string) => `Obciążenie: ${trimp} TRIMP.`,
    more: (pct: string) => `O ${pct}\u00a0% więcej niż tydzień wcześniej.`,
    less: (pct: string) => `O ${pct}\u00a0% mniej niż tydzień wcześniej.`,
    same: 'Mniej więcej tyle samo co tydzień wcześniej.',
    timeMore: (pct: string) =>
      `O ${pct}\u00a0% więcej czasu treningu niż tydzień wcześniej.`,
    timeLess: (pct: string) =>
      `O ${pct}\u00a0% mniej czasu treningu niż tydzień wcześniej.`,
    form: 'Twoja forma',
    fitness: 'Kondycja (CTL)',
    fatigue: 'Zmęczenie (ATL)',
    status: {
      fatigue: 'Duże zmęczenie',
      balanced: 'Równowaga',
      fresh: 'Pełna świeżość',
    },
    tsb: (status: string, tsb: string) =>
      `${status}: forma (TSB) na poziomie ${tsb}.`,
    trend: {
      up: 'Zmęczenie rośnie: to był mocny tydzień.',
      down: 'Zmęczenie spada: to był lżejszy tydzień.',
      stable: 'Zmęczenie stabilne w porównaniu z poprzednim tygodniem.',
    },
    next: 'Nadchodzący tydzień',
    nothingPlanned: 'Na razie nic nie zaplanowano.',
    race: (name: string, days: number) =>
      days === 1
        ? `Najbliższy start: ${name}, jutro.`
        : `Najbliższy start: ${name}, za ${days} dni.`,
    see: 'Zobacz mój tydzień',
    plan: 'Zaplanuj swój tydzień',
    garmin: 'Analizy oparte częściowo na danych z urządzeń Garmin.',
    news: {
      recordsTitle: 'Twoje rekordy tygodnia',
      sport: { RUN: 'Bieganie', RIDE: 'Kolarstwo', SWIM: 'Pływanie' },
      half: 'Półmaraton',
      marathon: 'Maraton',
      power: (d: string) => `Moc z ${d}`,
      before: (v: string) => `wcześniej: ${v}`,
      seeActivity: 'Zobacz trening',
      moreRecords: (n: number) =>
        `I jeszcze ${n} ${polishPlural(n, 'rekord', 'rekordy', 'rekordów')}.`,
      allRecords: 'Zobacz wszystkie moje rekordy',
      recordSubject: (label: string, value: string) =>
        `Nowy rekord: ${label} – ${value}`,
      recordsSubject: (n: number) =>
        `${n} ${polishPlural(n, 'nowy rekord', 'nowe rekordy', 'nowych rekordów')}`,
      streakTitle: 'Twoja seria',
      streak: (n: number) =>
        `${n} ${polishPlural(n, 'tydzień', 'tygodnie', 'tygodni')} z rzędu z co najmniej jednym treningiem.`,
      milestone: (n: number) =>
        `${n} ${polishPlural(n, 'tydzień', 'tygodnie', 'tygodni')} z rzędu z co najmniej jednym treningiem: kolejny kamień milowy.`,
      streakSubject: (n: number) =>
        `${n} ${polishPlural(n, 'tydzień', 'tygodnie', 'tygodni')} z rzędu`,
      statistics: 'Zobacz moje statystyki',
    },
    review: {
      subject: (year: number, figure: string, last: boolean) =>
        last
          ? `Twoje podsumowanie roku ${year}, do 2 stycznia · ${figure}`
          : `Twoje podsumowanie roku ${year} i Twój tydzień: ${figure}`,
      heading: (year: number, last: boolean) =>
        last
          ? `Twoje podsumowanie roku ${year}: zostało kilka dni`
          : `Twoje podsumowanie roku ${year} jest gotowe`,
      counted: (sessions: string) =>
        `${sessions} w tym roku. Resztę obejrzysz w minutę: Twoje godziny, dyscypliny i profil sportowca.`,
      plain: 'Twój rok w minutę: Twoje godziny, dyscypliny i profil sportowca.',
      until: 'Dostępne do 2 stycznia.',
      cta: 'Zobacz moje podsumowanie',
    },
  },
  NL: {
    subject: (figure: string) => `Je week: ${figure}`,
    plannedFigure: (done: number, planned: number) =>
      `${done} van ${planned} geplande ${planned > 1 ? 'trainingen' : 'training'}`,
    sessions: (n: number) => (n === 1 ? '1 training' : `${n} trainingen`),
    elevation: (m: string) => `${m} hoogtemeters`,
    rest: 'een rustweek',
    preview: 'Afgelopen week, je vorm en wat er komt.',
    title: 'Je week',
    past: 'Afgelopen week',
    labels: {
      sessions: 'Trainingen',
      time: 'Tijd',
      distance: 'Afstand',
      elevation: 'Hoogtemeters',
    },
    doneOf: (done: string, planned: string) => `${done} van ${planned}`,
    nothingDone: 'Afgelopen week is er geen training geregistreerd.',
    load: (trimp: string) => `Belasting: ${trimp} TRIMP.`,
    more: (pct: string) => `${pct}% meer dan de week ervoor.`,
    less: (pct: string) => `${pct}% minder dan de week ervoor.`,
    same: 'Ongeveer evenveel als de week ervoor.',
    timeMore: (pct: string) => `${pct}% meer trainingstijd dan de week ervoor.`,
    timeLess: (pct: string) =>
      `${pct}% minder trainingstijd dan de week ervoor.`,
    form: 'Je vorm',
    fitness: 'Fitheid (CTL)',
    fatigue: 'Vermoeidheid (ATL)',
    status: {
      fatigue: 'Hoge vermoeidheid',
      balanced: 'In balans',
      fresh: 'Heel fris',
    },
    tsb: (status: string, tsb: string) => `${status}: vorm (TSB) op ${tsb}.`,
    trend: {
      up: 'Vermoeidheid stijgt: het was een zware week.',
      down: 'Vermoeidheid daalt: het was een lichtere week.',
      stable: 'Vermoeidheid stabiel ten opzichte van de week ervoor.',
    },
    next: 'De komende week',
    nothingPlanned: 'Nog niets gepland.',
    race: (name: string, days: number) =>
      days === 1
        ? `Volgende wedstrijd: ${name}, morgen.`
        : `Volgende wedstrijd: ${name}, over ${days} dagen.`,
    see: 'Mijn week bekijken',
    plan: 'Plan je week',
    garmin: 'Inzichten deels afgeleid van gegevens van Garmin-apparaten.',
    news: {
      recordsTitle: 'Je records van de week',
      sport: { RUN: 'Hardlopen', RIDE: 'Fietsen', SWIM: 'Zwemmen' },
      half: 'Halve marathon',
      marathon: 'Marathon',
      power: (d: string) => `Vermogen over ${d}`,
      before: (v: string) => `was ${v}`,
      seeActivity: 'Training bekijken',
      moreRecords: (n: number) =>
        n === 1 ? 'En nog 1 record.' : `En nog ${n} records.`,
      allRecords: 'Al mijn records bekijken',
      recordSubject: (label: string, value: string) =>
        `Nieuw record: ${label} – ${value}`,
      recordsSubject: (n: number) => `${n} nieuwe records`,
      streakTitle: 'Je reeks',
      streak: (n: number) => `${n} weken op rij met minstens één training.`,
      milestone: (n: number) =>
        `${n} weken op rij met minstens één training: weer een mijlpaal.`,
      streakSubject: (n: number) => `${n} weken op rij`,
      statistics: 'Mijn statistieken bekijken',
    },
    review: {
      subject: (year: number, figure: string, last: boolean) =>
        last
          ? `Je ${year} in vogelvlucht, tot en met 2 januari · ${figure}`
          : `Je ${year} in vogelvlucht en je week: ${figure}`,
      heading: (year: number, last: boolean) =>
        last
          ? `Je ${year} in vogelvlucht: nog een paar dagen`
          : `Je ${year} in vogelvlucht staat klaar`,
      counted: (sessions: string) =>
        `${sessions} dit jaar. De rest bekijk je in een minuut: je uren, je sporten, je atletenprofiel.`,
      plain: 'Je jaar in een minuut: je uren, je sporten, je atletenprofiel.',
      until: 'Beschikbaar tot en met 2 januari.',
      cta: 'Mijn jaar in vogelvlucht bekijken',
    },
  },
} satisfies Record<EmailLanguage, unknown>;

/** Below this change, two weeks count as the same */
const SAME_WEEK_THRESHOLD = 0.1;
/** ATL change over the week, in points, that counts as a trend */
const TREND_POINTS = 3;
const MAX_SESSIONS_SHOWN = 10;
/** A streak is told from this many weeks */
export const STREAK_FROM = 3;
/**
 * The weeks that name the email: a month, two, three, half a year, then
 * every year. Every fourth week would make the subject wallpaper
 */
export function isStreakMilestone(weeks: number) {
  return [4, 8, 12, 26].includes(weeks) || (weeks > 0 && weeks % 52 === 0);
}
/** Above, the rest is a count: one fast run beats every shorter distance */
export const MAX_RECORDS_SHOWN = 3;

export function formStatus(tsb: number): FormStatus {
  return formZone(tsb);
}

export function fatigueTrend(atl: number, atlWeekBefore: number): Trend {
  const change = atl - atlWeekBefore;
  if (change >= TREND_POINTS) return 'up';
  if (change <= -TREND_POINTS) return 'down';
  return 'stable';
}

export interface WeeklyTotals {
  count: number;
  distance: number;
  movingTime: number;
  elevationGain: number;
  /** TRIMP of the week's activities */
  trimp: number;
}

export interface WeeklyRecapProps extends LifecycleEmailProps {
  past: WeeklyTotals & {
    /** Sessions planned in the week, and how many of them were done */
    planned: number;
    done: number;
  };
  previous: WeeklyTotals;
  /** At the end of the past week; null without any load computed */
  form: { ctl: number; atl: number; atlWeekBefore: number } | null;
  /** The week to come, in local dates */
  upcoming: { date: string; name: string; duration: number | null }[];
  nextRace: { name: string; daysLeft: number } | null;
  calendarUrl: string;
  /** Garmin data feeds the figures: its attribution is required */
  garmin: boolean;
  /** The Supporter bar, for non-Supporters who asked for news, some weeks */
  supporters: SupporterLine | null;
  /**
   * One sentence of AI analysis, for Supporters, on its own budget. Not
   * built yet; it must never read Strava data (Strava's API terms).
   */
  insight?: string | null;
  /**
   * The year review, out and not opened yet: told first, with the only
   * button. `sessions` is null when the count is too small to be the hook.
   */
  yearReview?: {
    year: number;
    sessions: number | null;
    url: string;
    /** The last Monday before the review closes */
    lastWeek: boolean;
  } | null;
  /**
   * Personal records beaten in the week, the longest efforts first; the
   * first ones (nothing stood before) are not records. Each opens its
   * activity
   */
  records?: {
    items: WeeklyRecord[];
    /** Where all records are */
    url: string;
  } | null;
  /** Weeks in a row with an activity, the past one included */
  streak?: { weeks: number; url: string } | null;
}

export interface WeeklyRecord {
  family: 'RUN' | 'RIDE' | 'SWIM';
  /** SPEED: seconds over `distance` metres. POWER: watts over `duration` seconds */
  type: 'SPEED' | 'POWER';
  distance: number | null;
  duration: number | null;
  value: number;
  previous: number;
  /** Its activity, null when it is gone */
  url: string | null;
}

/** 24:10, 1:02:45 */
function clock(seconds: number) {
  const total = Math.round(seconds);
  const pad = (n: number) => String(n).padStart(2, '0');
  const [h, m, sec] = [
    Math.floor(total / 3600),
    Math.floor((total % 3600) / 60),
    total % 60,
  ];
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** 5 s, 20 min, 1 h */
function effortLength(seconds: number) {
  if (seconds < 60) return `${seconds} s`;
  return seconds < 3600 ? `${seconds / 60} min` : `${seconds / 3600} h`;
}

/** The words of a record, shared with the email sent when one is beaten */
export const recordWords = (language: EmailLanguage) =>
  translations[language].news;

/** What a record is over, and its value and the one it beat */
export function recordTexts(language: EmailLanguage, record: WeeklyRecord) {
  const t = translations[language].news;
  if (record.type === 'POWER') {
    const watts = (value: number) => `${formatNumber(language, value)} W`;
    return {
      label: t.power(effortLength(record.duration ?? 0)),
      value: watts(record.value),
      previous: watts(record.previous),
    };
  }
  const metres = record.distance ?? 0;
  const label =
    metres === 21097.5
      ? t.half
      : metres === 42195
        ? t.marathon
        : metres < 1000
          ? `${metres} m`
          : `${formatNumber(language, metres / 1000, 1)} km`;
  return {
    label,
    value: clock(record.value),
    previous: clock(record.previous),
  };
}

function signed(value: number) {
  const rounded = Math.round(value);
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

/** The figure of the week, for the subject */
function figure(props: WeeklyRecapProps) {
  const { language, past } = props;
  const t = translations[language];
  if (past.planned > 0) return t.plannedFigure(past.done, past.planned);
  if (past.count === 0) return t.rest;
  const parts = [t.sessions(past.count)];
  if (past.distance >= 1000) parts.push(formatKm(language, past.distance));
  if (past.elevationGain >= 50) {
    parts.push(t.elevation(formatNumber(language, past.elevationGain)));
  }
  return parts.join(', ');
}

/** The week against the one before: on load when both have one, else time */
function comparison(props: WeeklyRecapProps): string | null {
  const { language, past, previous } = props;
  const t = translations[language];
  const byLoad = past.trimp > 0 && previous.trimp > 0;
  const [now, before] = byLoad
    ? [past.trimp, previous.trimp]
    : [past.movingTime, previous.movingTime];
  if (now <= 0 || before <= 0) return null;
  const change = now / before - 1;
  if (Math.abs(change) < SAME_WEEK_THRESHOLD) return t.same;
  const pct = formatNumber(language, Math.abs(change) * 100);
  if (byLoad) return change > 0 ? t.more(pct) : t.less(pct);
  return change > 0 ? t.timeMore(pct) : t.timeLess(pct);
}

export function buildWeeklyRecapEmail(props: WeeklyRecapProps): LifecycleEmail {
  const { language, past } = props;
  const t = translations[language];
  const review = props.yearReview ?? null;
  const records = props.records?.items.length ? props.records : null;
  const streak =
    props.streak && props.streak.weeks >= STREAK_FROM ? props.streak : null;
  const milestone = streak !== null && isStreakMilestone(streak.weeks);
  // The strongest news of the week names the email
  const subject = review
    ? t.review.subject(review.year, figure(props), review.lastWeek)
    : records
      ? records.items.length === 1
        ? t.news.recordSubject(
            recordTexts(language, records.items[0]).label,
            recordTexts(language, records.items[0]).value,
          )
        : t.subject(t.news.recordsSubject(records.items.length))
      : streak && milestone
        ? t.news.streakSubject(streak.weeks)
        : t.subject(figure(props));
  const calendarLabel = props.upcoming.length > 0 ? t.see : t.plan;
  const reviewBlocks: Block[] = review
    ? [
        subheading(t.review.heading(review.year, review.lastWeek)),
        paragraph(
          review.sessions === null
            ? t.review.plain
            : t.review.counted(t.sessions(review.sessions)),
        ),
        button({ href: review.url, label: t.review.cta }),
        note(t.review.until),
      ]
    : [];

  const newsBlocks: Block[] = [];
  if (records) {
    const more = records.items.length - MAX_RECORDS_SHOWN;
    newsBlocks.push(
      subheading(t.news.recordsTitle),
      ...records.items.slice(0, MAX_RECORDS_SHOWN).map((record) => {
        const texts = recordTexts(language, record);
        return paragraph(
          { strong: `${t.news.sport[record.family]} · ${texts.label}` },
          ` – ${texts.value} (${t.news.before(texts.previous)}). `,
          ...(record.url
            ? [{ href: record.url, label: t.news.seeActivity }]
            : []),
        );
      }),
      // The records page only when it holds more than the email
      ...(more > 0
        ? [
            paragraph(`${t.news.moreRecords(more)} `, {
              href: records.url,
              label: t.news.allRecords,
            }),
          ]
        : []),
    );
  }
  const pastBlocks: Block[] = [subheading(t.past)];
  if (past.count === 0 && past.planned === 0) {
    pastBlocks.push(paragraph(t.nothingDone));
  } else {
    pastBlocks.push(
      stats([
        {
          label: t.labels.sessions,
          value:
            past.planned > 0
              ? t.doneOf(
                  formatNumber(language, past.done),
                  formatNumber(language, past.planned),
                )
              : formatNumber(language, past.count),
        },
        {
          label: t.labels.time,
          value: formatDuration(language, past.movingTime),
        },
      ]),
    );
    if (past.distance >= 1000 || past.elevationGain > 0) {
      pastBlocks.push(
        stats([
          {
            label: t.labels.distance,
            value: formatKm(language, past.distance),
          },
          {
            label: t.labels.elevation,
            value: `${formatNumber(language, past.elevationGain)} m`,
          },
        ]),
      );
    }
    const compared = comparison(props);
    const load =
      past.trimp > 0 ? t.load(formatNumber(language, past.trimp)) : null;
    const line = [load, compared].filter(Boolean).join(' ');
    if (line) pastBlocks.push(paragraph(line));
  }
  if (props.insight) pastBlocks.push(paragraph(props.insight));

  // A footnote to the week's figures, not news above them
  const streakBlocks: Block[] = [];
  if (streak) {
    streakBlocks.push(
      subheading(t.news.streakTitle),
      paragraph(
        `${milestone ? t.news.milestone(streak.weeks) : t.news.streak(streak.weeks)} `,
        { href: streak.url, label: t.news.statistics },
      ),
    );
  }

  const formBlocks: Block[] = [];
  if (props.form && props.form.ctl >= 1) {
    const { ctl, atl, atlWeekBefore } = props.form;
    formBlocks.push(
      subheading(t.form),
      stats([
        { label: t.fitness, value: formatNumber(language, ctl) },
        { label: t.fatigue, value: formatNumber(language, atl) },
      ]),
      paragraph(
        `${t.tsb(t.status[formStatus(ctl - atl)], signed(ctl - atl))} ${t.trend[fatigueTrend(atl, atlWeekBefore)]}`,
      ),
    );
  }

  const planned = props.upcoming.length > 0;
  const nextBlocks: Block[] = [subheading(t.next)];
  if (planned) {
    nextBlocks.push(
      facts(
        props.upcoming.slice(0, MAX_SESSIONS_SHOWN).map((session) => ({
          label: capitalize(formatWeekday(language, session.date)),
          value:
            session.duration && session.duration > 0
              ? `${session.name} · ${formatDuration(language, session.duration)}`
              : session.name,
        })),
      ),
    );
  } else {
    nextBlocks.push(paragraph(t.nothingPlanned));
  }
  if (props.nextRace) {
    nextBlocks.push(
      paragraph(t.race(props.nextRace.name, props.nextRace.daysLeft)),
    );
  }

  const footBlocks: Block[] = [];
  if (props.garmin) footBlocks.push(note(t.garmin));
  if (props.supporters) {
    footBlocks.push(...supporterBar(language, props.supporters));
  }

  return {
    subject,
    ...renderEmail({
      language,
      title: subject,
      preview: t.preview,
      footer: props.footer,
      blocks: [
        heading(t.title),
        paragraph(greeting(language, props.name)),
        ...reviewBlocks,
        ...newsBlocks,
        ...pastBlocks,
        ...streakBlocks,
        ...formBlocks,
        ...nextBlocks,
        // Nothing planned: the one button asks to plan, not to look. With
        // the year review, its button stays the only one
        review
          ? paragraph({ href: props.calendarUrl, label: calendarLabel })
          : button({ href: props.calendarUrl, label: calendarLabel }),
        signature(props.signature),
        ...footBlocks,
      ],
    }),
  };
}
