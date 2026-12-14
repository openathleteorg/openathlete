import { BadRequestException, Injectable } from '@nestjs/common';

import {
  AiInsightKind,
  Feature,
  TrainingZone,
  WorkoutDto,
  activityAiSummarySchema,
  sessionExplanationSchema,
} from '@openathlete/shared';

import { formatRpe } from 'src/common/utils/rpe';
import { validTimeZone } from 'src/common/utils/time-zone';
import { sessionExplanationAgent } from 'src/mastra/agents';
import { AiService } from 'src/modules/ai';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { EVENT_INCLUDES } from 'src/modules/core/services/event-includes';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import {
  buildTrainingZonesContext,
  describeWorkoutStructure,
  formatGoalSummary,
} from 'src/modules/queue/utils/training-load-prompt.helpers';

import {
  buildMetricsContext,
  fetchAthleteMetrics,
  fetchAthleteZones,
  getLatestMetrics,
  withRetry,
} from '../../services/event-ai-helpers';
import {
  InsightBuilder,
  InsightParams,
  InsightRun,
  InsightSubject,
  readableEvent,
} from '../insight-builder';
import {
  cut,
  fetchTrainingLog,
  formatHours,
  formatTrainingLog,
} from '../training-log';

const DAY_MS = 24 * 3600 * 1000;
// How far back the structured sessions of the same sport are read, to tell
// what this one adds to them, and how many of them
const EARLIER_DAYS = 56;
const EARLIER_SESSIONS = 8;
// The days around the session, given in full
const AROUND_DAYS = 4;

export interface EarlierSession {
  date: Date;
  name: string;
  structure: string;
  /** Null when planned and not done */
  done: {
    movingTimeSec?: number;
    distanceM?: number;
    averageHeartrate?: number | null;
    averageWatts?: number | null;
    rpe?: number | null;
    analysis?: string;
  } | null;
}

/** The earlier structured sessions, oldest first, for the progression */
export function formatEarlierSessions(sessions: EarlierSession[]): string {
  if (!sessions.length) return 'None.';
  return sessions
    .map(({ date, name, structure, done }) => {
      const figures = done
        ? [
            done.movingTimeSec ? formatHours(done.movingTimeSec) : null,
            done.distanceM
              ? `${Math.round(done.distanceM / 100) / 10} km`
              : null,
            done.averageHeartrate
              ? `avg HR ${Math.round(done.averageHeartrate)}`
              : null,
            done.averageWatts ? `${Math.round(done.averageWatts)} W` : null,
            done.rpe ? `RPE ${formatRpe(done.rpe)}` : null,
          ].filter(Boolean)
        : [];
      const outcome = done
        ? `done${figures.length ? ` (${figures.join(', ')})` : ''}${done.analysis ? `. Analysis: ${cut(done.analysis)}` : ''}`
        : 'NOT DONE';
      return `- ${date.toISOString().slice(0, 10)} "${cut(name, 120)}": ${outcome}\n${structure
        .split('\n')
        .map((line) => `    ${line}`)
        .join('\n')}`;
    })
    .join('\n');
}

const SESSION_INCLUDE = {
  training: { include: { workout: EVENT_INCLUDES.training.include.workout } },
  athlete: {
    select: { user: { select: { userId: true, timeZone: true } } },
  },
};

@Injectable()
export class SessionExplanationBuilder implements InsightBuilder {
  readonly kind = AiInsightKind.SESSION_EXPLANATION;

  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private readonly ai: AiService,
  ) {}

  async subject(
    user: AuthUser,
    { eventId }: InsightParams,
  ): Promise<InsightSubject> {
    const event = await readableEvent(
      this.prisma,
      this.abilities,
      user,
      eventId,
      { training: { include: { workout: { select: { updatedAt: true } } } } },
    );
    if (!event.training) {
      throw new BadRequestException('Only planned sessions are explained');
    }
    // A session rewritten since is another session to explain
    const changedAt = new Date(
      Math.max(
        event.updatedAt.getTime(),
        event.training.workout?.updatedAt.getTime() ?? 0,
      ),
    );
    return {
      athleteId: event.athleteId,
      subjectKey: `event:${event.eventId}`,
      feature: Feature.AI_SESSION_EXPLANATION,
      changedAt,
    };
  }

  async generate({ insight, user, model, language }: InsightRun) {
    const eventId = Number(insight.subjectKey.slice('event:'.length));
    const event = await readableEvent(
      this.prisma,
      this.abilities,
      user,
      eventId,
      SESSION_INCLUDE,
    );
    const training = event.training;
    if (!training) throw new BadRequestException('Not a planned session');
    const { athleteId } = event;
    const timeZone = validTimeZone(event.athlete?.user.timeZone);

    const [zones, metrics, around, earlier, nextRace] = await Promise.all([
      fetchAthleteZones(this.prisma, athleteId),
      fetchAthleteMetrics(this.prisma, athleteId),
      fetchTrainingLog(this.prisma, {
        athleteId,
        start: new Date(event.startDate.getTime() - AROUND_DAYS * DAY_MS),
        end: new Date(event.startDate.getTime() + AROUND_DAYS * DAY_MS),
      }),
      this.prisma.event.findMany({
        where: {
          athleteId,
          type: 'TRAINING',
          startDate: {
            gte: new Date(event.startDate.getTime() - EARLIER_DAYS * DAY_MS),
            lt: new Date(event.startDate.getTime() - AROUND_DAYS * DAY_MS),
          },
          training: {
            sport: training.sport,
            workout: { steps: { some: {} } },
          },
        },
        orderBy: { startDate: 'desc' },
        take: EARLIER_SESSIONS,
        select: {
          name: true,
          startDate: true,
          training: {
            select: {
              doneAt: true,
              doneRpe: true,
              workout: EVENT_INCLUDES.training.include.workout,
              relatedActivity: {
                select: {
                  movingTime: true,
                  distance: true,
                  averageHeartrate: true,
                  averageWatts: true,
                  rpe: true,
                  aiSummary: true,
                },
              },
            },
          },
        },
      }),
      this.prisma.event.findFirst({
        where: {
          athleteId,
          type: 'COMPETITION',
          startDate: { gte: event.startDate },
        },
        orderBy: { startDate: 'asc' },
        select: { name: true, startDate: true },
      }),
    ]);
    const { summary, zoneLookup } = buildTrainingZonesContext(
      zones,
      training.sport,
    );
    const structure = describeWorkoutStructure(
      training.workout as unknown as WorkoutDto | null,
      zoneLookup,
      zones as unknown as TrainingZone[],
    );
    const earlierSessions = earlier.reverse().map((session): EarlierSession => {
      const activity = session.training?.relatedActivity;
      return {
        date: session.startDate,
        name: session.name,
        structure: describeWorkoutStructure(
          (session.training?.workout ?? null) as unknown as WorkoutDto | null,
          zoneLookup,
          zones as unknown as TrainingZone[],
        ),
        done: activity
          ? {
              movingTimeSec: activity.movingTime,
              distanceM: activity.distance,
              averageHeartrate: activity.averageHeartrate,
              averageWatts: activity.averageWatts,
              rpe: activity.rpe,
              analysis: activityAiSummarySchema.safeParse(activity.aiSummary)
                .data?.headline,
            }
          : session.training?.doneAt
            ? { rpe: session.training.doneRpe }
            : null,
      };
    });
    const daysToRace = nextRace
      ? Math.round(
          (nextRace.startDate.getTime() - event.startDate.getTime()) / DAY_MS,
        )
      : null;

    const prompt = `Write in ${language}.

THE SESSION TO EXPLAIN:
Name: "${cut(event.name, 120)}"
Sport: ${training.sport}
Day: ${event.startDate.toISOString().slice(0, 10)}
Goals: ${formatGoalSummary(training)}
${training.description ? `The coach's instructions: "${cut(training.description, 800)}"` : 'No written instructions.'}
Structure:
${structure}

THE DAYS AROUND IT (the session itself is in the list):
${formatTrainingLog(around, { timeZone, athleteUserId: event.athlete?.user.userId ?? 0 })}

THE STRUCTURED SESSIONS OF THE SAME SPORT IN THE 8 WEEKS BEFORE (oldest first):
${formatEarlierSessions(earlierSessions)}

${nextRace ? `NEXT RACE: "${cut(nextRace.name, 120)}", ${daysToRace} days after this session.` : 'No race planned.'}

ATHLETE:
${buildMetricsContext(getLatestMetrics(metrics))}
${summary}`;

    return withRetry(
      () =>
        this.ai.generateObject(
          sessionExplanationAgent,
          model,
          prompt,
          sessionExplanationSchema,
        ),
      2,
    );
  }
}
