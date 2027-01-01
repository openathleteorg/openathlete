import { Cycle } from '@openathlete/database';
import { CalendarWeekLoadSummary, painOutOf10 } from '@openathlete/shared';

import { addDaysToDateKey, zonedClock } from 'src/common/utils/time-zone';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { TrainingLoadService } from 'src/modules/core/services/training-load.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import {
  digestLines,
  questionnaireDigest,
} from 'src/modules/questionnaire/services/questionnaire-digest';

import {
  LogEvent,
  cut,
  fetchTrainingLog,
  formatTrainingLog,
  logTotals,
  sportName,
} from './training-log';

const DAY_MS = 24 * 3600 * 1000;

export interface PeriodAthlete {
  athleteId: number;
  user: { userId: number; firstName: string; timeZone: string | null };
}

/** The Monday (YYYY-MM-DD) of the week `instant` falls in, in `timeZone` */
export function mondayOf(instant: Date, timeZone: string): string {
  const { date } = zonedClock(instant, timeZone);
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDaysToDateKey(date, -((weekday + 6) % 7));
}

function loadLines(weeks: CalendarWeekLoadSummary[]): string {
  return weeks
    .map((week) => {
      const form =
        week.ctl !== undefined && week.tsb !== undefined
          ? `, fitness (CTL) ${Math.round(week.ctl)}, form (TSB) ${Math.round(week.tsb)}${week.formProjected ? ' projected' : ''}`
          : '';
      return `- week of ${new Date(week.weekStart).toISOString().slice(0, 10)}: load done ${Math.round(week.actualLoad)}, planned ${Math.round(week.plannedLoad)}${form}`;
    })
    .join('\n');
}

/**
 * The time off drawn on the calendar, so a missed week reads as a trip or an
 * illness rather than a lack of will, and with the sports it left possible.
 */
export function timeOffLines(
  periods: Pick<
    Cycle,
    'kind' | 'name' | 'description' | 'startDate' | 'endDate' | 'allowedSports'
  >[],
  timeZone: string,
): string {
  const day = (instant: Date) => zonedClock(instant, timeZone).date;
  return periods
    .map((period) => {
      const sports = period.allowedSports.length
        ? `only possible: ${period.allowedSports.map(sportName).join(', ')}`
        : 'no training possible';
      const words = [period.name, period.description]
        .filter(Boolean)
        .map((text) => `"${cut(text, 160)}"`)
        .join(' ');
      return `- ${period.kind.toLowerCase()}, ${day(period.startDate)} to ${day(period.endDate)}: ${sports}${words && `, ${words}`}`;
    })
    .join('\n');
}

/**
 * What happened for an athlete between two instants, as the prompt block
 * the period agents read: the log, its totals, the load of those weeks and
 * the four before, questionnaires, injuries and time off,
 * the week after included. `events` is returned for
 * callers that need to know whether there was anything at all.
 */
export async function periodContext(
  deps: { prisma: PrismaService; load: TrainingLoadService },
  {
    user,
    athlete,
    start,
    end,
    now = new Date(),
  }: {
    /** Who reads: bounds the questionnaires and the load they may see */
    user: AuthUser;
    athlete: PeriodAthlete;
    start: Date;
    end: Date;
    now?: Date;
  },
): Promise<{ events: LogEvent[]; text: string }> {
  const timeZone = athlete.user.timeZone || 'UTC';
  const { athleteId } = athlete;
  const [events, weeks, questionnaires, injuries, timeOff] = await Promise.all([
    fetchTrainingLog(deps.prisma, { athleteId, start, end }),
    deps.load
      .getWeeklyTrimpSummary(
        user,
        new Date(start.getTime() - 28 * DAY_MS),
        end,
        athleteId,
      )
      // The load is context: its absence must not cost the whole insight
      .catch(() => [] as CalendarWeekLoadSummary[]),
    questionnaireDigest(
      deps.prisma,
      user,
      { athleteId, start, end, timeZone },
      now,
    ),
    deps.prisma.athleteInjury.findMany({
      where: {
        athleteId,
        OR: [{ status: { not: 'RESOLVED' } }, { updatedAt: { gte: start } }],
      },
      orderBy: { updatedAt: 'desc' },
      take: 8,
    }),
    // The agents also comment on the week to come
    deps.prisma.cycle.findMany({
      where: {
        athleteId,
        kind: { not: 'TRAINING' },
        startDate: { lt: new Date(end.getTime() + 7 * DAY_MS) },
        endDate: { gte: start },
      },
      orderBy: { startDate: 'asc' },
      take: 8,
    }),
  ]);

  const questionnaireText = digestLines(questionnaires);
  const sections = [
    `PERIOD: ${zonedClock(start, timeZone).date} to ${zonedClock(new Date(end.getTime() - 1), timeZone).date} (today is ${zonedClock(now, timeZone).date})`,
    `TOTALS: ${logTotals(events, now)}`,
    `DAY BY DAY:\n${formatTrainingLog(events, { timeZone, athleteUserId: athlete.user.userId, now }) || 'Nothing planned, nothing recorded.'}`,
    weeks.length
      ? `TRAINING LOAD BY WEEK (TRIMP; the weeks before the period give the usual level):\n${loadLines(weeks)}`
      : '',
    questionnaireText
      ? `QUESTIONNAIRE ANSWERS (the athlete's own words):\n${questionnaireText}`
      : '',
    injuries.length
      ? `INJURIES DECLARED:\n${injuries
          .map(
            (injury) =>
              `- ${cut(injury.location, 60)}: ${injury.status.toLowerCase()}, pain ${painOutOf10(injury.painScore)}/10, "${cut(injury.context, 160)}"`,
          )
          .join('\n')}`
      : '',
    timeOff.length
      ? `TIME OFF ON THE CALENDAR (this period and the 7 days after):\n${timeOffLines(timeOff, timeZone)}`
      : '',
  ];
  return { events, text: sections.filter(Boolean).join('\n\n') };
}
