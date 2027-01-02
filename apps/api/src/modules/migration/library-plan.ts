import {
  type SPORT_TYPE,
  type TrainingPlanContent,
  trainingPlanContentSchema,
} from '@openathlete/shared';

import {
  daysBetweenDateKeys,
  weekStartOfDateKey,
  weekdayOfDateKey,
} from 'src/modules/core/helpers/plan-dates';

import { contentHash } from './archive';
import { type BundleSession, plannedSeconds } from './bundle';

/** Plans start on a Monday, as the library's plans do */
const MONDAY = 1;

/**
 * A dated plan sent to the library, without an athlete: its weeks from the
 * first session's Monday, each session on its weekday, so the coach applies
 * it to whoever they want from the library. Throws past the library's
 * longest plan.
 */
export function libraryPlanOf(
  sessions: BundleSession[],
  name: string,
): TrainingPlanContent {
  const dates = sessions.map((session) => session.date).sort();
  const firstWeek = weekStartOfDateKey(dates[0], MONDAY);
  const weekCount =
    Math.floor(daysBetweenDateKeys(firstWeek, dates[dates.length - 1]) / 7) + 1;
  const weeks = Array.from({ length: weekCount }, (_, index) => ({
    weekNumber: index + 1,
    theme: null,
    sessions:
      [] as TrainingPlanContent['cycles'][number]['weeks'][number]['sessions'],
  }));
  for (const session of [...sessions].sort((a, b) =>
    a.date.localeCompare(b.date),
  )) {
    weeks[
      Math.floor(daysBetweenDateKeys(firstWeek, session.date) / 7)
    ].sessions.push({
      dayOfWeek: weekdayOfDateKey(session.date),
      startTime: session.time ?? null,
      name: session.name,
      sport: session.sport,
      description: session.description ?? '',
      goalDistance: session.plannedDistance ?? null,
      goalDuration: plannedSeconds(session),
      workout: session.steps.length > 0 ? { steps: session.steps } : null,
    });
  }
  return trainingPlanContentSchema.parse({
    cycles: [{ name, description: '', phase: null, weeks }],
  });
}

/** The same sessions make the same plan: importing again adds no copy */
export function libraryPlanId(sessions: BundleSession[]): string {
  return contentHash(
    sessions
      .map((session) => session.externalId)
      .sort()
      .join('|'),
  );
}

/** The sport most of its sessions are, for the library's filters */
export function mainSportOf(sessions: BundleSession[]): SPORT_TYPE | null {
  const counts = new Map<SPORT_TYPE, number>();
  for (const { sport } of sessions)
    counts.set(sport, (counts.get(sport) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
