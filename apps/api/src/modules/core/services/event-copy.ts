import { NotFoundException } from '@nestjs/common';

import { EventType, Prisma } from '@openathlete/database';
import {
  mapPrismaWorkoutToDto,
  mapWorkoutDtoToPrisma,
} from '@openathlete/shared';

import { addZonedDays } from 'src/common/utils/time-zone';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  OWN_SESSION,
  resolveTargetsOrRefuse,
} from '../helpers/athlete-targets';
import { routeCopy } from '../helpers/training-route';

/** What can be copied or moved: plans, never activities */
export const SHIFTABLE_TYPES = [
  EventType.TRAINING,
  EventType.COMPETITION,
  EventType.NOTE,
  EventType.QUESTIONNAIRE,
];

const WORKOUT_INCLUDE = {
  steps: {
    include: {
      targets: true,
      repeatBlock: { include: { childSteps: { include: { targets: true } } } },
    },
    orderBy: { orderIndex: 'asc' },
  },
} satisfies Prisma.WorkoutInclude;

export const SOURCE_INCLUDE = {
  training: {
    include: { workout: { include: WORKOUT_INCLUDE }, route: true },
  },
  competition: true,
  note: true,
  questionnaire: { select: { questionnaireId: true, clubId: true } },
  athlete: { select: { user: { select: { timeZone: true } } } },
} satisfies Prisma.EventInclude;

export type SourceEvent = Prisma.EventGetPayload<{
  include: typeof SOURCE_INCLUDE;
}>;

/**
 * The events a user may copy among those they picked. Only its author places
 * a questionnaire: another coach's stays behind when a whole week is copied,
 * and is refused when nothing else is.
 */
export async function copyableBy<
  T extends { questionnaire?: { questionnaireId: number } | null },
>(
  prisma: Pick<PrismaService, 'questionnaire'>,
  userId: number,
  events: T[],
): Promise<T[]> {
  const ids = events.flatMap((event) =>
    event.questionnaire ? [event.questionnaire.questionnaireId] : [],
  );
  if (!ids.length) return events;
  const written = await prisma.questionnaire.findMany({
    where: { questionnaireId: { in: ids }, coachUserId: userId },
    select: { questionnaireId: true },
  });
  const own = new Set(written.map((row) => row.questionnaireId));
  const copyable = events.filter(
    ({ questionnaire }) =>
      !questionnaire || own.has(questionnaire.questionnaireId),
  );
  if (!copyable.length) {
    throw new NotFoundException('Questionnaire not found');
  }
  return copyable;
}

/** Same wall clock time, `offsetDays` later, in the athlete's time zone */
export function shiftedDates(event: SourceEvent, offsetDays: number) {
  const timeZone = event.athlete?.user.timeZone ?? 'UTC';
  return {
    startDate: addZonedDays(event.startDate, offsetDays, timeZone),
    endDate: addZonedDays(event.endDate, offsetDays, timeZone),
  };
}

/**
 * A copy of the plan, with its workout. Not the link to an activity: the
 * copy is still to do. The load estimate does not depend on the date, so it
 * carries over instead of asking the AI again.
 */
export function copyOf(
  event: SourceEvent,
  offsetDays: number,
  createdById: number,
  steps?: WorkoutSteps | null,
): Prisma.EventCreateInput {
  return copyTo(event, {
    athleteId: event.athleteId,
    ...shiftedDates(event, offsetDays),
    steps,
    keepLoad: true,
    createdById,
  });
}

export type WorkoutSteps = ReturnType<typeof mapPrismaWorkoutToDto>['steps'];

/** The workout's steps, in the shape the API writes them back */
export const stepsOf = (event: SourceEvent): WorkoutSteps | null =>
  event.training?.workout
    ? mapPrismaWorkoutToDto(event.training.workout).steps
    : null;

/** Each source's workout resolved for its own athlete, by event id, for `copyOf` */
export async function resolvedStepsOf(
  prisma: Pick<PrismaService, 'trainingZone' | 'athleteMetric' | 'athlete'>,
  sources: SourceEvent[],
): Promise<Map<number, WorkoutSteps>> {
  const placed = sources.flatMap((event) => {
    const steps = stepsOf(event);
    return event.athleteId && steps
      ? [{ event, athleteId: event.athleteId, steps }]
      : [];
  });
  const resolved = await resolveTargetsOrRefuse(
    prisma,
    placed.map(({ event, athleteId, steps }) => ({
      athleteId,
      sport: event.training?.sport,
      steps,
      origin: OWN_SESSION,
    })),
  );
  return new Map(placed.map(({ event }, i) => [event.eventId, resolved[i]]));
}

export type CopyTarget = {
  athleteId: number | null;
  startDate: Date;
  endDate: Date;
  /**
   * Steps resolved for the target athlete (`athlete-targets`); required when
   * the copy goes to another athlete, the source's are kept else.
   */
  steps?: WorkoutSteps | null;
  /** The load estimate holds for the same athlete only */
  keepLoad: boolean;
  /** Shared by the copies of one operation, to undo them together */
  batchId?: string;
  /** Who makes the copy, its author; none for club sessions */
  createdById?: number;
};

/** A copy of the plan into any calendar, at the given dates. */
export function copyTo(
  event: SourceEvent,
  target: CopyTarget,
): Prisma.EventCreateInput {
  const base = {
    name: event.name,
    type: event.type,
    startDate: target.startDate,
    endDate: target.endDate,
    ...(target.batchId && { batchId: target.batchId }),
    ...(target.createdById && {
      createdBy: { connect: { userId: target.createdById } },
    }),
    ...(target.athleteId && {
      athlete: { connect: { athleteId: target.athleteId } },
    }),
  };

  if (event.training) {
    const {
      eventTrainingId: _id,
      eventId: _eventId,
      relatedActivityId: _activity,
      // The comment thread stays with the original session (it is unique)
      messageThreadId: _thread,
      workout,
      route,
      estimatedLoad,
      // A copy is still to do
      doneAt: _doneAt,
      doneDuration: _doneDuration,
      doneRpe: _doneRpe,
      doneNote: _doneNote,
      ...training
    } = event.training;
    if (workout && !target.steps && target.athleteId !== event.athleteId) {
      throw new Error('Steps for another athlete must be resolved first');
    }
    const steps = target.steps ?? stepsOf(event);
    return {
      ...base,
      training: {
        create: {
          ...training,
          ...(target.keepLoad && { estimatedLoad }),
          ...(workout &&
            steps && {
              workout: { create: mapWorkoutDtoToPrisma({ steps }) },
            }),
          // Where an athlete runs is theirs: never handed to another one
          ...(route &&
            target.athleteId &&
            target.athleteId === event.athleteId && {
              route: { create: routeCopy(route) },
            }),
        },
      },
    };
  }
  if (event.competition) {
    const {
      eventCompetitionId: _id,
      eventId: _eventId,
      relatedActivityId: _activity,
      links,
      ...competition
    } = event.competition;
    // Links, place and origin go with the copy: it is the same race
    return {
      ...base,
      competition: {
        create: { ...competition, links: links as Prisma.InputJsonValue },
      },
    };
  }
  if (event.note) {
    const { eventNoteId: _id, eventId: _eventId, ...note } = event.note;
    return { ...base, note: { create: note } };
  }
  if (event.questionnaire) {
    // The questionnaire, not its answers: the copy is still to answer
    const { questionnaireId, clubId } = event.questionnaire;
    return {
      ...base,
      questionnaire: {
        create: {
          questionnaire: { connect: { questionnaireId } },
          // The club only reads the answers of its own athletes
          ...(clubId &&
            target.athleteId === event.athleteId && {
              club: { connect: { clubId } },
            }),
        },
      },
    };
  }
  return base;
}
