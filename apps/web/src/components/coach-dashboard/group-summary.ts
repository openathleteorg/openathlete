import { CoachDashboardAthleteRowDto } from '@openathlete/shared';

export type GroupSummary = {
  athletes: number;
  plannedSessions: number;
  completedSessions: number;
  /** Done over planned sessions, null when nothing was planned */
  compliancePercent: number | null;
  /** Seconds of activity over the period, all athletes together */
  completedTime: number;
  /** Mean form (TSB) of the athletes who have one, null when none has */
  averageTsb: number | null;
  /** Athletes with an alert or a message to read */
  toWatch: number;
  /** Athletes per state of the day; null without the readiness tool */
  readiness: Record<ReadinessLevel, number> | null;
};

export type ReadinessLevel = 'alert' | 'watch' | 'ok' | 'unknown';

export const readinessLevelOf = (
  row: CoachDashboardAthleteRowDto,
): ReadinessLevel | null =>
  'locked' in row.readiness ? null : row.readiness.level;

/**
 * What a group did over the period. Sessions are summed before dividing,
 * so an athlete with one planned session weighs as much as one session,
 * not as much as an athlete with ten.
 */
export function summarizeGroup(
  rows: CoachDashboardAthleteRowDto[],
): GroupSummary {
  const sum = (pick: (row: CoachDashboardAthleteRowDto) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  const plannedSessions = sum((row) => row.plannedSessions);
  const completedSessions = sum((row) => row.completedSessions);
  const forms = rows.flatMap((row) => (row.form ? [row.form.tsb] : []));
  return {
    athletes: rows.length,
    plannedSessions,
    completedSessions,
    compliancePercent:
      plannedSessions > 0
        ? Math.round(
            (Math.min(completedSessions, plannedSessions) / plannedSessions) *
              100,
          )
        : null,
    completedTime: sum((row) => row.completedTime),
    averageTsb: forms.length
      ? forms.reduce((total, tsb) => total + tsb, 0) / forms.length
      : null,
    toWatch: rows.filter(
      (row) => row.alerts.length > 0 || row.unreadMessages > 0,
    ).length,
    readiness: rows.some((row) => readinessLevelOf(row) !== null)
      ? rows.reduce(
          (counts, row) => {
            const level = readinessLevelOf(row);
            if (level) counts[level] += 1;
            return counts;
          },
          { alert: 0, watch: 0, ok: 0, unknown: 0 },
        )
      : null,
  };
}

/** How soon a coach should look at a row; null when nothing calls for it */
export function watchTone(
  row: CoachDashboardAthleteRowDto,
): 'alert' | 'watch' | 'info' | null {
  const urgent = row.alerts.some(
    (alert) =>
      alert.type === 'pain' ||
      alert.type === 'threshold' ||
      (alert.type === 'baseline' && alert.level === 'alert'),
  );
  if (urgent) return 'alert';
  if (row.alerts.some((alert) => alert.type === 'baseline')) return 'watch';
  return row.alerts.length > 0 || row.unreadMessages > 0 ? 'info' : null;
}

const TONE_ORDER = { alert: 0, watch: 1, info: 2 };

/**
 * The athletes to look at today, the most urgent first; among equals, the
 * one waiting for an answer comes before the one who did not train.
 */
export function rowsToWatch(
  rows: CoachDashboardAthleteRowDto[],
): CoachDashboardAthleteRowDto[] {
  return rows
    .flatMap((row) => {
      const tone = watchTone(row);
      return tone ? [{ row, rank: TONE_ORDER[tone] }] : [];
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        Number(b.row.unreadMessages > 0) - Number(a.row.unreadMessages > 0),
    )
    .map(({ row }) => row);
}
