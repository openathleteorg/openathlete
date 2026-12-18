import {
  StaffReportAthleteDto,
  StaffReportDto,
  emailLanguageSchema,
} from '@openathlete/shared';

import { sharpLoadRise } from 'src/modules/monitoring/services/staff-report.service';

import {
  CoachWeeklyAthlete,
  CoachWeeklyProps,
  CoachWeeklyState,
  buildCoachWeeklyEmail,
} from './coach-weekly.template';

const athlete = (
  overrides: Partial<CoachWeeklyAthlete> = {},
): CoachWeeklyAthlete => ({
  name: 'Ana Lopez',
  missed: 2,
  loadRise: 0.45,
  answers: 1,
  calendarUrl: 'https://app.example/dashboard/calendar/7',
  ...overrides,
});

const reportAthlete = (
  overrides: Partial<StaffReportAthleteDto> = {},
): StaffReportAthleteDto => ({
  athleteId: 7,
  firstName: 'Ana',
  lastName: 'Lopez',
  level: 'alert',
  reasons: [
    {
      kind: 'hrv',
      level: 'alert',
      since: '2026-11-20',
      current: 48,
      low: 55,
      high: 65,
      unit: 'ms',
      metricType: 'HRV_LAST_NIGHT_AVG',
      acknowledged: false,
      recent: [],
    },
  ],
  moves: [{ kind: 'hrv_low' }],
  missed: 0,
  loadRise: null,
  answers: 0,
  ...overrides,
});

function state(overrides: Partial<StaffReportDto> = {}): CoachWeeklyState {
  return {
    report: {
      week: '2026-W47',
      from: '2026-11-16',
      to: '2026-11-22',
      asOf: '2026-11-22',
      counts: { alert: 1, watch: 0, ok: 1, unknown: 0 },
      athletes: [
        reportAthlete(),
        reportAthlete({
          athleteId: 8,
          firstName: 'Tom',
          lastName: 'Ray',
          level: 'ok',
          reasons: [],
          moves: [
            { kind: 'weight', change: -0.025, from: 72, to: 70.2 },
            { kind: 'pain', location: 'knee', painScore: 6 },
            { kind: 'questionnaires', answered: 1, total: 3 },
          ],
        }),
      ],
      groups: [],
      garmin: false,
      ...overrides,
    },
    monitoringUrl: (id) => `https://app.example/dashboard/monitoring/${id}`,
    reportUrl: 'https://app.example/dashboard/coach/report?week=2026-W47',
  };
}

function props(overrides: Partial<CoachWeeklyProps> = {}): CoachWeeklyProps {
  return {
    language: 'FR',
    name: 'Léa',
    signature: 'Tristan',
    footer: { kind: 'account' },
    athletes: [athlete()],
    dashboardUrl: 'https://app.example/dashboard/coach',
    garmin: false,
    ...overrides,
  };
}

describe('buildCoachWeeklyEmail', () => {
  it('names each athlete with what to look at', () => {
    const email = buildCoachWeeklyEmail(props());
    expect(email.subject).toBe('Tes athlètes : 1 à regarder cette semaine');
    expect(email.text).toContain(
      'Ana Lopez : 2 séances manquées · charge en forte hausse : +45\u00a0% sur la moyenne des 4 semaines d’avant · 1 questionnaire rempli. Son calendrier (https://app.example/dashboard/calendar/7)',
    );
    expect(email.text).toContain(
      'Ouvrir le tableau de bord: https://app.example/dashboard/coach',
    );
  });

  it('only says what applies', () => {
    const { text } = buildCoachWeeklyEmail(
      props({
        language: 'EN',
        athletes: [athlete({ missed: 0, loadRise: null, answers: 3 })],
      }),
    );
    expect(text).toContain('Ana Lopez: 3 questionnaires answered. ');
  });

  it('shows fifteen athletes, then counts the others', () => {
    const athletes = Array.from({ length: 17 }, (_, i) =>
      athlete({ name: `Athlete ${i}` }),
    );
    const { text } = buildCoachWeeklyEmail(props({ athletes }));
    expect(text).toContain('Athlete 14');
    expect(text).not.toContain('Athlete 15');
    expect(text).toContain('Et 2 autres athlètes.');
  });

  it('tells the group state and what moved, even with no training news', () => {
    const email = buildCoachWeeklyEmail(
      props({ language: 'EN', athletes: [], state: state() }),
    );
    expect(email.subject).toBe('Your athletes: what moved this week');
    expect(email.text).toContain('State of the group');
    expect(email.text).not.toContain('worth a look');
    expect(email.text).toContain(
      'Ana Lopez: Alert · HRV Avg (Night) below their norm for 3 days (48 ms, norm 55–65 ms). Their follow-up (https://app.example/dashboard/monitoring/7)',
    );
    expect(email.text).not.toContain('Tom Ray: Within');
    expect(email.text).toContain('What moved');
    expect(email.text).toContain(
      'Tom Ray: weight −2.5% over the week (70.2 kg) · pain reported: knee (6/10) · questionnaires answered: 1 of 3.',
    );
    expect(email.text).toContain('Ana Lopez: HRV below their norm all week.');
    expect(email.text).toContain(
      'See the full report (https://app.example/dashboard/coach/report?week=2026-W47)',
    );
  });

  it('gives each of three groups its lines, then points to the report', () => {
    const groups = ['A', 'B', 'C', 'D'].map((name, i) => ({
      athleteGroupId: i + 1,
      name: `Group ${name}`,
      counts: { alert: 1, watch: 0, ok: 0, unknown: 0 },
      athleteIds: [7],
    }));
    const { text } = buildCoachWeeklyEmail(
      props({ language: 'EN', state: state({ groups }) }),
    );
    expect(text).toContain('Group A');
    // An athlete in several groups is listed once
    expect(text).not.toContain('Group B');
    expect(text).not.toContain('Group D');
    expect(text).toContain('And 1 more group. See all');
    expect(text).toContain('Training');
  });

  it('lists fifteen flagged athletes, worst first, then links to all', () => {
    const athletes = Array.from({ length: 17 }, (_, i) =>
      reportAthlete({ athleteId: i + 1, firstName: `Athlete${i}` }),
    );
    const { text } = buildCoachWeeklyEmail(
      props({
        athletes: [],
        state: state({
          athletes,
          counts: { alert: 17, watch: 0, ok: 0, unknown: 0 },
        }),
      }),
    );
    expect(text).toContain('Athlete14');
    expect(text).not.toContain('Athlete15 ');
    expect(text).toContain('Et 2 autres athlètes. Voir tout');
  });

  it('leaves the state out when no athlete has data', () => {
    const { text } = buildCoachWeeklyEmail(
      props({
        language: 'EN',
        state: state({
          athletes: [],
          counts: { alert: 0, watch: 0, ok: 0, unknown: 4 },
        }),
      }),
    );
    expect(text).not.toContain('State of the group');
  });

  it.each(emailLanguageSchema.options)('is written in %s', (language) => {
    const email = buildCoachWeeklyEmail(
      props({ language, garmin: true, state: state() }),
    );
    expect(email.subject).toBeTruthy();
    expect(email.text).not.toContain('undefined');
  });
});

describe('sharpLoadRise', () => {
  it('flags a week 30% and 50 TRIMP above the usual one', () => {
    expect(sharpLoadRise(200, 100)).toBe(1);
    expect(sharpLoadRise(130, 100)).toBeNull();
    expect(sharpLoadRise(200, 150)).toBeCloseTo(1 / 3);
  });

  it('ignores small loads and athletes without a usual load', () => {
    expect(sharpLoadRise(60, 20)).toBeNull();
    expect(sharpLoadRise(300, 0)).toBeNull();
  });
});
