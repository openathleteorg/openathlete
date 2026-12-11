import {
  type EmailLanguage,
  type StaffReportAthleteDto,
  type StaffReportDto,
  type StaffReportMoveDto,
  metricProfile,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { monitoringAlertNotification } from '../../../push/monitoring-alert';
import {
  Block,
  button,
  heading,
  note,
  paragraph,
  signature,
  stats,
  subheading,
} from '../../core/blocks';
import { formatNumber, polishPlural } from '../../core/format';
import { renderEmail } from '../../core/layout';
import { LifecycleEmail, LifecycleEmailProps, greeting } from './common';

const translations = {
  FR: {
    // Between the athlete's name and what to look at
    sep: ' : ',
    subject: (n: number) =>
      n === 1
        ? 'Tes athlètes : 1 à regarder cette semaine'
        : `Tes athlètes : ${n} à regarder cette semaine`,
    preview: 'Séances manquées, charge en hausse, questionnaires remplis.',
    title: 'Tes athlètes cette semaine',
    intro: 'Voici ceux qui méritent un coup d’œil après la semaine passée.',
    missed: (n: number) =>
      n === 1 ? '1 séance manquée' : `${n} séances manquées`,
    load: (pct: string) =>
      `charge en forte hausse : +${pct}\u00a0% sur la moyenne des 4 semaines d’avant`,
    answers: (n: number) =>
      n === 1 ? '1 questionnaire rempli' : `${n} questionnaires remplis`,
    calendar: 'Son calendrier',
    more: (n: number) =>
      n === 1 ? 'Et 1 autre athlète.' : `Et ${n} autres athlètes.`,
    button: 'Ouvrir le tableau de bord',
    subjectMoves: 'Tes athlètes : ce qui a bougé cette semaine',
    groupTitle: 'État du groupe',
    group: {
      alert: 'En alerte',
      watch: 'À surveiller',
      ok: 'Dans la norme',
      unknown: 'Sans données',
    },
    movesTitle: 'Ce qui a bougé',
    followUp: 'Son suivi',
    others: 'Sans groupe',
    otherGroups: (n: number) =>
      n === 1 ? 'Et 1 autre groupe.' : `Et ${n} autres groupes.`,
    seeAll: 'Voir tout',
    reasonPain: (location: string) => `douleur : ${location}`,
    reasonForm: 'forme très basse',
    reasonQuestionnaire: 'questionnaire sans réponse',
    moveWeight: (change: string, value: string) =>
      `poids ${change}\u00a0% sur la semaine (${value})`,
    moveHrvLow: 'VFC sous sa norme toute la semaine',
    movePain: (location: string, score: string) =>
      `douleur signalée : ${location} (${score}/10)`,
    moveQuestionnaires: (answered: number, total: number) =>
      `questionnaires remplis : ${answered} sur ${total}`,
    trainingTitle: 'Entraînement',
    report: 'Voir le rapport complet',
    garmin: "Analyses issues en partie de données d'appareils Garmin.",
  },
  EN: {
    // Between the athlete's name and what to look at
    sep: ': ',
    subject: (n: number) =>
      n === 1
        ? 'Your athletes: 1 to look at this week'
        : `Your athletes: ${n} to look at this week`,
    preview: 'Missed sessions, rising load, questionnaires answered.',
    title: 'Your athletes this week',
    intro: 'These are the ones worth a look after last week.',
    missed: (n: number) =>
      n === 1 ? '1 missed session' : `${n} missed sessions`,
    load: (pct: string) =>
      `load sharply up: +${pct}% on the average of the 4 weeks before`,
    answers: (n: number) =>
      n === 1 ? '1 questionnaire answered' : `${n} questionnaires answered`,
    calendar: 'Their calendar',
    more: (n: number) =>
      n === 1 ? 'And 1 more athlete.' : `And ${n} more athletes.`,
    button: 'Open the dashboard',
    subjectMoves: 'Your athletes: what moved this week',
    groupTitle: 'State of the group',
    group: {
      alert: 'Alert',
      watch: 'To watch',
      ok: 'Within their norm',
      unknown: 'No data',
    },
    movesTitle: 'What moved',
    followUp: 'Their follow-up',
    others: 'No group',
    otherGroups: (n: number) =>
      n === 1 ? 'And 1 more group.' : `And ${n} more groups.`,
    seeAll: 'See all',
    reasonPain: (location: string) => `pain: ${location}`,
    reasonForm: 'form very low',
    reasonQuestionnaire: 'questionnaire not answered',
    moveWeight: (change: string, value: string) =>
      `weight ${change}% over the week (${value})`,
    moveHrvLow: 'HRV below their norm all week',
    movePain: (location: string, score: string) =>
      `pain reported: ${location} (${score}/10)`,
    moveQuestionnaires: (answered: number, total: number) =>
      `questionnaires answered: ${answered} of ${total}`,
    trainingTitle: 'Training',
    report: 'See the full report',
    garmin: 'Insights derived in part from Garmin device-sourced data.',
  },
  IT: {
    // Between the athlete's name and what to look at
    sep: ': ',
    subject: (n: number) =>
      n === 1
        ? 'I tuoi atleti: 1 da guardare questa settimana'
        : `I tuoi atleti: ${n} da guardare questa settimana`,
    preview: 'Sessioni saltate, carico in aumento, questionari compilati.',
    title: 'I tuoi atleti questa settimana',
    intro: 'Ecco quelli che meritano un’occhiata dopo la settimana passata.',
    missed: (n: number) =>
      n === 1 ? '1 sessione saltata' : `${n} sessioni saltate`,
    load: (pct: string) =>
      `carico in forte aumento: +${pct}% sulla media delle 4 settimane prima`,
    answers: (n: number) =>
      n === 1 ? '1 questionario compilato' : `${n} questionari compilati`,
    calendar: 'Il suo calendario',
    more: (n: number) =>
      n === 1 ? 'E 1 altro atleta.' : `E altri ${n} atleti.`,
    button: 'Apri la dashboard',
    subjectMoves: 'I tuoi atleti: cosa è cambiato questa settimana',
    groupTitle: 'Stato del gruppo',
    group: {
      alert: 'In allerta',
      watch: 'Da tenere d’occhio',
      ok: 'Nella norma',
      unknown: 'Senza dati',
    },
    movesTitle: 'Cosa è cambiato',
    followUp: 'Il suo monitoraggio',
    others: 'Senza gruppo',
    otherGroups: (n: number) =>
      n === 1 ? 'E 1 altro gruppo.' : `E altri ${n} gruppi.`,
    seeAll: 'Vedi tutto',
    reasonPain: (location: string) => `dolore: ${location}`,
    reasonForm: 'forma molto bassa',
    reasonQuestionnaire: 'questionario senza risposta',
    moveWeight: (change: string, value: string) =>
      `peso ${change}% nella settimana (${value})`,
    moveHrvLow: 'HRV sotto la sua norma tutta la settimana',
    movePain: (location: string, score: string) =>
      `dolore segnalato: ${location} (${score}/10)`,
    moveQuestionnaires: (answered: number, total: number) =>
      `questionari compilati: ${answered} su ${total}`,
    trainingTitle: 'Allenamento',
    report: 'Vedi il resoconto completo',
    garmin: 'Analisi derivate in parte da dati di dispositivi Garmin.',
  },
  ES: {
    // Between the athlete's name and what to look at
    sep: ': ',
    subject: (n: number) =>
      n === 1
        ? 'Tus atletas: 1 para revisar esta semana'
        : `Tus atletas: ${n} para revisar esta semana`,
    preview: 'Sesiones perdidas, carga en aumento, cuestionarios respondidos.',
    title: 'Tus atletas esta semana',
    intro: 'Estos son los que merecen un vistazo tras la semana pasada.',
    missed: (n: number) =>
      n === 1 ? '1 sesión perdida' : `${n} sesiones perdidas`,
    load: (pct: string) =>
      `carga muy en aumento: +${pct}\u00a0% sobre la media de las 4 semanas anteriores`,
    answers: (n: number) =>
      n === 1 ? '1 cuestionario respondido' : `${n} cuestionarios respondidos`,
    calendar: 'Su calendario',
    more: (n: number) => (n === 1 ? 'Y 1 atleta más.' : `Y ${n} atletas más.`),
    button: 'Abrir el panel',
    subjectMoves: 'Tus atletas: lo que cambió esta semana',
    groupTitle: 'Estado del grupo',
    group: {
      alert: 'En alerta',
      watch: 'A vigilar',
      ok: 'Dentro de su norma',
      unknown: 'Sin datos',
    },
    movesTitle: 'Lo que cambió',
    followUp: 'Su seguimiento',
    others: 'Sin grupo',
    otherGroups: (n: number) =>
      n === 1 ? 'Y 1 grupo más.' : `Y ${n} grupos más.`,
    seeAll: 'Ver todo',
    reasonPain: (location: string) => `dolor: ${location}`,
    reasonForm: 'forma muy baja',
    reasonQuestionnaire: 'cuestionario sin responder',
    moveWeight: (change: string, value: string) =>
      `peso ${change}\u00a0% en la semana (${value})`,
    moveHrvLow: 'VFC por debajo de su norma toda la semana',
    movePain: (location: string, score: string) =>
      `dolor indicado: ${location} (${score}/10)`,
    moveQuestionnaires: (answered: number, total: number) =>
      `cuestionarios respondidos: ${answered} de ${total}`,
    trainingTitle: 'Entrenamiento',
    report: 'Ver el informe completo',
    garmin: 'Análisis derivados en parte de datos de dispositivos Garmin.',
  },
  PT_BR: {
    // Between the athlete's name and what to look at
    sep: ': ',
    subject: (n: number) =>
      n === 1
        ? 'Seus atletas: 1 para olhar esta semana'
        : `Seus atletas: ${n} para olhar esta semana`,
    preview: 'Treinos perdidos, carga em alta, questionários respondidos.',
    title: 'Seus atletas esta semana',
    intro: 'Estes merecem uma olhada depois da semana passada.',
    missed: (n: number) =>
      n === 1 ? '1 treino perdido' : `${n} treinos perdidos`,
    load: (pct: string) =>
      `carga em forte alta: +${pct}% sobre a média das 4 semanas anteriores`,
    answers: (n: number) =>
      n === 1 ? '1 questionário respondido' : `${n} questionários respondidos`,
    calendar: 'Calendário',
    more: (n: number) =>
      n === 1 ? 'E mais 1 atleta.' : `E mais ${n} atletas.`,
    button: 'Abrir o painel',
    subjectMoves: 'Seus atletas: o que mudou nesta semana',
    groupTitle: 'Estado do grupo',
    group: {
      alert: 'Em alerta',
      watch: 'A observar',
      ok: 'Dentro da norma',
      unknown: 'Sem dados',
    },
    movesTitle: 'O que mudou',
    followUp: 'Acompanhamento',
    others: 'Sem grupo',
    otherGroups: (n: number) =>
      n === 1 ? 'E mais 1 grupo.' : `E mais ${n} grupos.`,
    seeAll: 'Ver tudo',
    reasonPain: (location: string) => `dor: ${location}`,
    reasonForm: 'forma muito baixa',
    reasonQuestionnaire: 'questionário sem resposta',
    moveWeight: (change: string, value: string) =>
      `peso ${change}% na semana (${value})`,
    moveHrvLow: 'VFC abaixo da norma a semana toda',
    movePain: (location: string, score: string) =>
      `dor relatada: ${location} (${score}/10)`,
    moveQuestionnaires: (answered: number, total: number) =>
      `questionários respondidos: ${answered} de ${total}`,
    trainingTitle: 'Treino',
    report: 'Ver o relatório completo',
    garmin: 'Análises derivadas em parte de dados de dispositivos Garmin.',
  },
  DE: {
    // Between the athlete's name and what to look at
    sep: ': ',
    subject: (n: number) =>
      n === 1
        ? 'Deine Athleten: 1 zum Anschauen diese Woche'
        : `Deine Athleten: ${n} zum Anschauen diese Woche`,
    preview:
      'Verpasste Einheiten, steigende Belastung, ausgefüllte Fragebögen.',
    title: 'Deine Athleten diese Woche',
    intro: 'Diese verdienen nach der letzten Woche einen Blick.',
    missed: (n: number) =>
      n === 1 ? '1 verpasste Einheit' : `${n} verpasste Einheiten`,
    load: (pct: string) =>
      `Belastung stark gestiegen: +${pct}\u00a0% gegenüber dem Schnitt der 4 Wochen davor`,
    answers: (n: number) =>
      n === 1 ? '1 Fragebogen ausgefüllt' : `${n} Fragebögen ausgefüllt`,
    calendar: 'Kalender',
    more: (n: number) =>
      n === 1 ? 'Und 1 weiterer Athlet.' : `Und ${n} weitere Athleten.`,
    button: 'Dashboard öffnen',
    subjectMoves: 'Deine Athleten: was sich diese Woche bewegt hat',
    groupTitle: 'Zustand der Gruppe',
    group: {
      alert: 'Warnung',
      watch: 'Im Blick behalten',
      ok: 'Im üblichen Bereich',
      unknown: 'Keine Daten',
    },
    movesTitle: 'Was sich bewegt hat',
    followUp: 'Verlauf ansehen',
    others: 'Ohne Gruppe',
    otherGroups: (n: number) =>
      n === 1 ? 'Und 1 weitere Gruppe.' : `Und ${n} weitere Gruppen.`,
    seeAll: 'Alle ansehen',
    reasonPain: (location: string) => `Schmerzen: ${location}`,
    reasonForm: 'Form sehr niedrig',
    reasonQuestionnaire: 'Fragebogen unbeantwortet',
    moveWeight: (change: string, value: string) =>
      `Gewicht ${change}\u00a0% in der Woche (${value})`,
    moveHrvLow: 'HRV die ganze Woche unter der Norm',
    movePain: (location: string, score: string) =>
      `Schmerzen gemeldet: ${location} (${score}/10)`,
    moveQuestionnaires: (answered: number, total: number) =>
      `Fragebögen beantwortet: ${answered} von ${total}`,
    trainingTitle: 'Training',
    report: 'Den vollständigen Bericht ansehen',
    garmin: 'Erkenntnisse teilweise aus Daten von Garmin-Geräten abgeleitet.',
  },
  PL: {
    // Between the athlete's name and what to look at
    sep: ': ',
    subject: (n: number) =>
      `Twoi zawodnicy: ${n} do sprawdzenia w tym tygodniu`,
    preview: 'Opuszczone treningi, rosnące obciążenie, wypełnione ankiety.',
    title: 'Twoi zawodnicy w tym tygodniu',
    intro: 'Oto ci, którym warto się przyjrzeć po minionym tygodniu.',
    missed: (n: number) =>
      `${n} ${polishPlural(n, 'opuszczony trening', 'opuszczone treningi', 'opuszczonych treningów')}`,
    load: (pct: string) =>
      `obciążenie mocno w górę: +${pct}\u00a0% względem średniej z 4 poprzednich tygodni`,
    answers: (n: number) =>
      `${n} ${polishPlural(n, 'wypełniona ankieta', 'wypełnione ankiety', 'wypełnionych ankiet')}`,
    calendar: 'Kalendarz',
    more: (n: number) =>
      n === 1 ? 'I jeszcze 1 zawodnik.' : `I jeszcze ${n} zawodników.`,
    button: 'Otwórz panel',
    subjectMoves: 'Twoi zawodnicy: co się zmieniło w tym tygodniu',
    groupTitle: 'Stan grupy',
    group: {
      alert: 'Alarm',
      watch: 'Do obserwacji',
      ok: 'W normie',
      unknown: 'Brak danych',
    },
    movesTitle: 'Co się zmieniło',
    followUp: 'Monitoring',
    others: 'Bez grupy',
    otherGroups: (n: number) =>
      `I jeszcze ${n} ${polishPlural(n, 'grupa', 'grupy', 'grup')}.`,
    seeAll: 'Zobacz wszystko',
    reasonPain: (location: string) => `ból: ${location}`,
    reasonForm: 'bardzo niska forma',
    reasonQuestionnaire: 'ankieta bez odpowiedzi',
    moveWeight: (change: string, value: string) =>
      `waga ${change}\u00a0% w tygodniu (${value})`,
    moveHrvLow: 'HRV poniżej normy przez cały tydzień',
    movePain: (location: string, score: string) =>
      `zgłoszony ból: ${location} (${score}/10)`,
    moveQuestionnaires: (answered: number, total: number) =>
      `wypełnione ankiety: ${answered} z ${total}`,
    trainingTitle: 'Trening',
    report: 'Zobacz pełny raport',
    garmin: 'Analizy oparte częściowo na danych z urządzeń Garmin.',
  },
  NL: {
    // Between the athlete's name and what to look at
    sep: ': ',
    subject: (n: number) => `Je atleten: ${n} om naar te kijken deze week`,
    preview:
      'Gemiste trainingen, stijgende belasting, ingevulde vragenlijsten.',
    title: 'Je atleten deze week',
    intro: 'Deze verdienen een blik na afgelopen week.',
    missed: (n: number) =>
      n === 1 ? '1 gemiste training' : `${n} gemiste trainingen`,
    load: (pct: string) =>
      `belasting flink omhoog: +${pct}% ten opzichte van het gemiddelde van de 4 weken ervoor`,
    answers: (n: number) =>
      n === 1 ? '1 vragenlijst ingevuld' : `${n} vragenlijsten ingevuld`,
    calendar: 'Agenda',
    more: (n: number) =>
      n === 1 ? 'En nog 1 atleet.' : `En nog ${n} atleten.`,
    button: 'Dashboard openen',
    subjectMoves: 'Je atleten: wat er deze week veranderde',
    groupTitle: 'Stand van de groep',
    group: {
      alert: 'Alarm',
      watch: 'In de gaten houden',
      ok: 'Binnen hun norm',
      unknown: 'Geen gegevens',
    },
    movesTitle: 'Wat er veranderde',
    followUp: 'Opvolging',
    others: 'Zonder groep',
    otherGroups: (n: number) =>
      n === 1 ? 'En nog 1 groep.' : `En nog ${n} groepen.`,
    seeAll: 'Alles bekijken',
    reasonPain: (location: string) => `pijn: ${location}`,
    reasonForm: 'vorm zeer laag',
    reasonQuestionnaire: 'vragenlijst niet ingevuld',
    moveWeight: (change: string, value: string) =>
      `gewicht ${change}% over de week (${value})`,
    moveHrvLow: 'HRV de hele week onder de norm',
    movePain: (location: string, score: string) =>
      `pijn gemeld: ${location} (${score}/10)`,
    moveQuestionnaires: (answered: number, total: number) =>
      `vragenlijsten ingevuld: ${answered} van ${total}`,
    trainingTitle: 'Training',
    report: 'Het volledige rapport bekijken',
    garmin: 'Inzichten deels afgeleid van gegevens van Garmin-apparaten.',
  },
} satisfies Record<EmailLanguage, unknown>;

const MAX_ATHLETES_SHOWN = 15;

export interface CoachWeeklyAthlete {
  name: string;
  /** Planned trainings of the past week with no activity linked */
  missed: number;
  /** Rise of the week's TRIMP over the 4 weeks before, as a ratio; null if not sharp */
  loadRise: number | null;
  /** The coach's questionnaires the athlete answered during the week */
  answers: number;
  calendarUrl: string;
}

/** The group's state and what moved, from the staff report */
export interface CoachWeeklyState {
  report: StaffReportDto;
  /** Follow-up page of an athlete */
  monitoringUrl: (athleteId: number) => string;
  reportUrl: string;
}

export interface CoachWeeklyProps extends LifecycleEmailProps {
  /** Only athletes with something to look at, most signals first */
  athletes: CoachWeeklyAthlete[];
  /** Absent without the readiness tool: the email stays the training one */
  state?: CoachWeeklyState | null;
  dashboardUrl: string;
  /** Garmin data feeds the loads shown */
  garmin: boolean;
}

/** Groups the email details; the others are in the report */
const MAX_GROUPS_SHOWN = 3;

const displayName = (athlete: StaffReportAthleteDto) =>
  [athlete.firstName, athlete.lastName].filter(Boolean).join(' ') ||
  `#${athlete.athleteId}`;

/** Something of the state or of the week the coach should hear about */
export const staffReportHasNews = (report: StaffReportDto) =>
  report.counts.alert + report.counts.watch > 0 ||
  report.athletes.some((athlete) => athlete.moves.length > 0);

export function buildCoachWeeklyEmail(props: CoachWeeklyProps): LifecycleEmail {
  const { language, athletes } = props;
  const t = translations[language];
  const subject = athletes.length ? t.subject(athletes.length) : t.subjectMoves;
  const number = (value: number, digits = 1) =>
    formatNumber(language, value, digits);
  const reasonText = (
    signal: StaffReportAthleteDto['reasons'][number],
    asOf: string,
  ): string => {
    if (signal.kind === 'pain') return t.reasonPain(signal.label ?? '');
    if (signal.kind === 'form') return t.reasonForm;
    if (signal.kind === 'questionnaire_missing') return t.reasonQuestionnaire;
    if (signal.current === null) return signal.label ?? signal.kind;
    const profile = signal.metricType ? metricProfile(signal.metricType) : null;
    return monitoringAlertNotification(language as Language, '', {
      metricKey: signal.metricType ?? signal.kind,
      label: signal.label,
      current: signal.current,
      low: signal.low,
      high: signal.high,
      unit: signal.unit,
      decimals: profile?.decimals ?? 1,
      since: signal.since ?? asOf,
      today: asOf,
    }).body;
  };
  const moveText = (move: StaffReportMoveDto): string => {
    switch (move.kind) {
      case 'weight':
        return t.moveWeight(
          `${move.change > 0 ? '+' : '−'}${number(Math.abs(move.change) * 100)}`,
          `${number(move.to)} kg`,
        );
      case 'hrv_low':
        return t.moveHrvLow;
      case 'pain':
        return t.movePain(move.location, number(move.painScore, 0));
      case 'questionnaires':
        return t.moveQuestionnaires(move.answered, move.total);
    }
  };

  const stateBlocks: Block[] = [];
  const state = props.state;
  if (state) {
    const { report } = state;
    const byId = new Map(
      report.athletes.map((athlete) => [athlete.athleteId, athlete]),
    );
    const flagged = (ids: number[]) =>
      ids
        .map((id) => byId.get(id)!)
        .filter(
          (athlete) => athlete.level === 'alert' || athlete.level === 'watch',
        );
    // Fifteen athletes at most, worst first; an athlete in two groups once
    const listed = new Set<number>();
    const lines = (list: StaffReportAthleteDto[]) =>
      list
        .filter((athlete) => !listed.has(athlete.athleteId))
        .slice(0, MAX_ATHLETES_SHOWN - listed.size)
        .map((athlete) => {
          listed.add(athlete.athleteId);
          return paragraph(
            { strong: displayName(athlete) },
            `${t.sep}${t.group[athlete.level]} · ${athlete.reasons
              .map((reason) => reasonText(reason, report.asOf))
              .join(' · ')}. `,
            { href: state.monitoringUrl(athlete.athleteId), label: t.followUp },
          );
        });
    const tiles = (counts: StaffReportDto['counts']) =>
      stats(
        (['alert', 'watch', 'ok', 'unknown'] as const).map((level) => ({
          label: t.group[level],
          value: formatNumber(language, counts[level]),
        })),
      );
    const allFlagged = flagged(report.athletes.map((a) => a.athleteId));
    if (report.counts.alert + report.counts.watch + report.counts.ok > 0) {
      stateBlocks.push(subheading(t.groupTitle), tiles(report.counts));
      if (report.groups.length) {
        const shownGroups = report.groups.slice(0, MAX_GROUPS_SHOWN);
        for (const group of shownGroups) {
          const groupLines = lines(flagged(group.athleteIds));
          if (!groupLines.length) continue;
          stateBlocks.push(
            paragraph({ strong: group.name ?? t.others }),
            ...groupLines,
          );
        }
        if (report.groups.length > shownGroups.length) {
          stateBlocks.push(
            paragraph(
              `${t.otherGroups(report.groups.length - shownGroups.length)} `,
              { href: state.reportUrl, label: t.seeAll },
            ),
          );
        }
      } else {
        stateBlocks.push(...lines(allFlagged));
      }
      const unlisted = allFlagged.length - listed.size;
      // Hidden groups already point to the report
      if (unlisted > 0 && report.groups.length <= MAX_GROUPS_SHOWN) {
        stateBlocks.push(
          paragraph(`${t.more(unlisted)} `, {
            href: state.reportUrl,
            label: t.seeAll,
          }),
        );
      }
    }
    const moved = report.athletes.filter((athlete) => athlete.moves.length);
    if (moved.length) {
      const shown = moved.slice(0, MAX_ATHLETES_SHOWN);
      stateBlocks.push(
        subheading(t.movesTitle),
        ...shown.map((athlete) =>
          paragraph(
            { strong: displayName(athlete) },
            `${t.sep}${athlete.moves.map(moveText).join(' · ')}.`,
          ),
        ),
        ...(moved.length > shown.length
          ? [
              paragraph(`${t.more(moved.length - shown.length)} `, {
                href: state.reportUrl,
                label: t.seeAll,
              }),
            ]
          : []),
      );
    }
  }

  const shown = athletes.slice(0, MAX_ATHLETES_SHOWN);
  const athleteBlocks: Block[] = shown.map((athlete) => {
    const signals = [
      athlete.missed > 0 ? t.missed(athlete.missed) : null,
      athlete.loadRise !== null
        ? t.load(formatNumber(language, athlete.loadRise * 100))
        : null,
      athlete.answers > 0 ? t.answers(athlete.answers) : null,
    ].filter((signal): signal is string => signal !== null);
    return paragraph(
      { strong: athlete.name },
      `${t.sep}${signals.join(' · ')}. `,
      { href: athlete.calendarUrl, label: t.calendar },
    );
  });
  const hidden = athletes.length - shown.length;
  const trainingBlocks: Block[] = athleteBlocks.length
    ? [
        ...(stateBlocks.length ? [subheading(t.trainingTitle)] : []),
        paragraph(t.intro),
        ...athleteBlocks,
        ...(hidden > 0 ? [paragraph(t.more(hidden))] : []),
      ]
    : [];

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
        ...stateBlocks,
        ...trainingBlocks,
        button({ href: props.dashboardUrl, label: t.button }),
        ...(state
          ? [paragraph({ href: state.reportUrl, label: t.report })]
          : []),
        signature(props.signature),
        ...(props.garmin ? [note(t.garmin)] : []),
      ],
    }),
  };
}
