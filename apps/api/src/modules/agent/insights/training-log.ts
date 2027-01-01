import { Prisma } from '@openathlete/database';
import { activityAiSummarySchema } from '@openathlete/shared';

import { formatRpe } from 'src/common/utils/rpe';
import { zonedClock } from 'src/common/utils/time-zone';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/**
 * An athlete's calendar over a span, as text for the AI agents that read a
 * period (weekly review, digest, notes): what was planned, what was done,
 * and what the athlete said about it.
 */

const LOG_INCLUDE = {
  training: {
    select: {
      sport: true,
      description: true,
      goalDuration: true,
      goalDistance: true,
      goalRpe: true,
      doneAt: true,
      doneRpe: true,
      doneNote: true,
      relatedActivityId: true,
    },
  },
  competition: {
    select: {
      sport: true,
      priority: true,
      goalDistance: true,
      relatedActivityId: true,
    },
  },
  note: { select: { description: true } },
  activity: {
    select: {
      eventActivityId: true,
      sport: true,
      distance: true,
      movingTime: true,
      elevationGain: true,
      averageHeartrate: true,
      rpe: true,
      aiSummary: true,
      feedbackQuestions: {
        select: { questionText: true, answerText: true },
      },
      relatedTraining: { select: { event: { select: { name: true } } } },
      relatedCompetition: { select: { event: { select: { name: true } } } },
      messageThread: {
        select: {
          messages: {
            orderBy: { createdAt: 'asc' as const },
            take: 12,
            select: { content: true, senderId: true, createdAt: true },
          },
        },
      },
    },
  },
} satisfies Prisma.EventInclude;

export type LogEvent = Prisma.EventGetPayload<{ include: typeof LOG_INCLUDE }>;

export async function fetchTrainingLog(
  prisma: PrismaService,
  { athleteId, start, end }: { athleteId: number; start: Date; end: Date },
): Promise<LogEvent[]> {
  return prisma.event.findMany({
    where: {
      athleteId,
      type: { in: ['TRAINING', 'COMPETITION', 'ACTIVITY', 'NOTE'] },
      startDate: { gte: start, lt: end },
    },
    include: LOG_INCLUDE,
    orderBy: { startDate: 'asc' },
    // A span is four weeks at most: more is a data problem, not a plan
    take: 200,
  });
}

/** Free text is the athlete's or the coach's: data, kept short */
export const cut = (text: string, max = 280) => {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

export function formatHours(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
}

const km = (meters: number) => `${Math.round(meters / 100) / 10} km`;
export const sportName = (sport: string) =>
  sport.toLowerCase().replace(/_/g, ' ');

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dayLabel(instant: Date, timeZone: string): string {
  const { date } = zonedClock(instant, timeZone);
  return `${WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${date}`;
}

function plannedLine(event: LogEvent, now: Date): string | null {
  const planned = event.training ?? event.competition;
  if (!planned) return null;
  const goals = [
    'goalDuration' in planned && planned.goalDuration
      ? formatHours(planned.goalDuration)
      : null,
    planned.goalDistance ? km(planned.goalDistance) : null,
    'goalRpe' in planned && planned.goalRpe
      ? `target RPE ${formatRpe(planned.goalRpe)}`
      : null,
  ].filter(Boolean);
  const training = event.training;
  const outcome = planned.relatedActivityId
    ? 'done (see its activity)'
    : training?.doneAt
      ? `marked done without a recording${training.doneRpe ? `, RPE ${formatRpe(training.doneRpe)}` : ''}${training.doneNote ? `, note: "${cut(training.doneNote)}"` : ''}`
      : event.startDate < now
        ? 'NOT DONE'
        : 'to come';
  const kind = event.competition
    ? `RACE${event.competition.priority ? ` (priority ${event.competition.priority})` : ''}`
    : 'PLANNED';
  const description = training?.description
    ? `\n    Coach's instructions: "${cut(training.description, 400)}"`
    : '';
  return `- ${kind} ${sportName(planned.sport)} "${event.name}"${goals.length ? ` ${goals.join(', ')}` : ''}: ${outcome}${description}`;
}

function activityLines(event: LogEvent, athleteUserId: number): string | null {
  const activity = event.activity;
  if (!activity) return null;
  const figures = [
    formatHours(activity.movingTime),
    activity.distance > 0 ? km(activity.distance) : null,
    activity.elevationGain > 50
      ? `${Math.round(activity.elevationGain)} m climbed`
      : null,
    activity.averageHeartrate
      ? `avg HR ${Math.round(activity.averageHeartrate)}`
      : null,
    activity.rpe ? `RPE ${formatRpe(activity.rpe)}` : null,
  ].filter(Boolean);
  const plan =
    activity.relatedTraining?.event.name ??
    activity.relatedCompetition?.event.name;
  const lines = [
    `- ACTIVITY ${sportName(activity.sport)} "${event.name}" ${figures.join(', ')}${plan ? ` [for the plan "${plan}"]` : ' [not in the plan]'}`,
  ];
  const summary = activityAiSummarySchema.safeParse(activity.aiSummary);
  if (summary.success) lines.push(`    Analysis: ${summary.data.headline}`);
  for (const question of activity.feedbackQuestions) {
    if (!question.answerText) continue;
    lines.push(
      `    Athlete answered "${cut(question.questionText, 120)}": "${cut(question.answerText)}"`,
    );
  }
  for (const message of activity.messageThread?.messages ?? []) {
    lines.push(
      `    Comment by the ${message.senderId === athleteUserId ? 'athlete' : 'coach'}: "${cut(message.content)}"`,
    );
  }
  return lines.join('\n');
}

/**
 * The log, a day per block. `athleteUserId` tells the athlete's comments
 * from their coaches'.
 */
export function formatTrainingLog(
  events: LogEvent[],
  {
    timeZone,
    athleteUserId,
    now = new Date(),
  }: { timeZone: string; athleteUserId: number; now?: Date },
): string {
  const days = new Map<string, string[]>();
  for (const event of events) {
    const line =
      plannedLine(event, now) ??
      activityLines(event, athleteUserId) ??
      (event.note
        ? `- NOTE "${event.name}": ${cut(event.note.description)}`
        : null);
    if (!line) continue;
    const day = dayLabel(event.startDate, timeZone);
    days.set(day, [...(days.get(day) ?? []), line]);
  }
  return [...days.entries()]
    .map(([day, lines]) => `${day}\n${lines.join('\n')}`)
    .join('\n');
}

/** Totals a model should not have to add up itself */
export function logTotals(events: LogEvent[], now = new Date()): string {
  const activities = events.flatMap((event) => event.activity ?? []);
  const planned = events.filter(
    (event) => (event.training || event.competition) && event.startDate < now,
  );
  const missed = planned.filter((event) => {
    const session = event.training ?? event.competition;
    return !session?.relatedActivityId && !event.training?.doneAt;
  });
  const seconds = activities.reduce((sum, item) => sum + item.movingTime, 0);
  const meters = activities.reduce((sum, item) => sum + item.distance, 0);
  return [
    `${activities.length} activities, ${formatHours(seconds)}, ${km(meters)}`,
    `${planned.length} sessions planned so far, ${missed.length} not done`,
  ].join('; ');
}
