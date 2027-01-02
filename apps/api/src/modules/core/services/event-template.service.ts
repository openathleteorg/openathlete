import { subject } from '@casl/ability';

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  EventTemplate,
  EventType,
  Prisma,
  Event as PrismaEvent,
} from '@openathlete/database';
import {
  CreateEventTemplateDto,
  Event,
  startOfDay,
  zoneReferenceSchema,
} from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  OWN_SESSION,
  copiedFrom,
  resolveStepsOrRefuse,
} from '../helpers/athlete-targets';
import {
  libraryWhere,
  requireLibrary,
  requireLibraryItem,
} from '../helpers/template-library';
import { resolveTargetsForAthlete } from '../helpers/workout-zones';
import { EVENT_INCLUDES } from './event-includes';
import { EventService } from './event.service';

const WORKOUT_STEPS_INCLUDE = {
  steps: {
    include: {
      targets: true,
      repeatBlock: {
        include: {
          childSteps: {
            include: { targets: true },
          },
        },
      },
    },
    orderBy: { orderIndex: 'asc' },
  },
} as const satisfies Prisma.WorkoutInclude;

type StepRow = Prisma.WorkoutGetPayload<{
  include: typeof WORKOUT_STEPS_INCLUDE;
}>['steps'][number];

function copyTarget(target: StepRow['targets'][number]) {
  const reference = zoneReferenceSchema.safeParse(target.zoneReference);
  return {
    targetType: target.targetType,
    targetMin: target.targetMin,
    targetMax: target.targetMax,
    targetValue: target.targetValue,
    metricType: target.metricType,
    // Prisma refuses null for a JSON column: leaving it out stores NULL
    ...(reference.success ? { zoneReference: reference.data } : {}),
  };
}

function copySteps(steps: StepRow[]) {
  return steps.map((step) => ({
    orderIndex: step.orderIndex,
    stepType: step.stepType,
    name: step.name,
    notes: step.notes,
    durationType: step.durationType,
    durationValue: step.durationValue,
    durationTarget: step.durationTarget,
    exerciseRef: step.exerciseRef,
    tempo: step.tempo,
    side: step.side,
    swimStroke: step.swimStroke,
    swimDrill: step.swimDrill,
    swimEquipment: step.swimEquipment,
    targets: {
      create: step.targets.map(copyTarget),
    },
    repeatBlock: step.repeatBlock
      ? {
          create: {
            repetitions: step.repeatBlock.repetitions,
            kind: step.repeatBlock.kind,
            intervalSeconds: step.repeatBlock.intervalSeconds,
            timeCapSeconds: step.repeatBlock.timeCapSeconds,
            childSteps: {
              create: step.repeatBlock.childSteps.map((childStep) => ({
                orderIndex: childStep.orderIndex,
                stepType: childStep.stepType,
                name: childStep.name,
                notes: childStep.notes,
                durationType: childStep.durationType,
                durationValue: childStep.durationValue,
                durationTarget: childStep.durationTarget,
                exerciseRef: childStep.exerciseRef,
                tempo: childStep.tempo,
                side: childStep.side,
                swimStroke: childStep.swimStroke,
                swimDrill: childStep.swimDrill,
                swimEquipment: childStep.swimEquipment,
                targets: {
                  create: childStep.targets.map(copyTarget),
                },
              })),
            },
          },
        }
      : undefined,
  }));
}

@Injectable()
export class EventTemplateService {
  constructor(
    private readonly prisma: PrismaService,
    private eventService: EventService,
    private readonly abilities: CaslAbilityFactory,
  ) {}

  async getMyEventTemplates(
    user: AuthUser,
    search?: string,
    clubId: number | null = null,
  ) {
    await requireLibrary(this.prisma, user.userId, clubId, 'use');
    const templates = await this.prisma.eventTemplate.findMany({
      where: {
        ...libraryWhere(user.userId, clubId),
        ...(search && {
          event: {
            name: {
              contains: search,
              mode: 'insensitive',
            },
          },
        }),
      },
      include: {
        event: {
          include: EVENT_INCLUDES,
        },
        folder: true,
      },
    });
    return templates.map((t) => ({
      ...t,
      event: this.eventService.prismaEventToEvent(t.event),
    }));
  }

  /** A folder of the same library, or a 400: never another one's */
  private async assertFolderIn(
    folderId: number | null | undefined,
    userId: number,
    clubId: number | null,
  ) {
    if (folderId === null || folderId === undefined) return;
    const folder = await this.prisma.eventTemplateFolder.findFirst({
      where: {
        eventTemplateFolderId: folderId,
        ...libraryWhere(userId, clubId),
      },
      select: { eventTemplateFolderId: true },
    });
    if (!folder) {
      throw new BadRequestException('The folder is not in this library');
    }
  }

  async createEventTemplate(user: AuthUser, body: CreateEventTemplateDto) {
    const clubId = body.clubId ?? null;
    await requireLibrary(this.prisma, user.userId, clubId, 'edit');
    await this.assertFolderIn(body.folderId, user.userId, clubId);
    const source = await this.prisma.event.findUnique({
      where: { eventId: body.eventId },
      select: {
        type: true,
        athleteId: true,
        training: { select: { sport: true } },
      },
    });
    // The library holds sessions; questionnaires have their own
    if (source?.type === EventType.QUESTIONNAIRE) {
      throw new BadRequestException('Questionnaires are not templates');
    }
    const event = await this.eventService.duplicateEvent(user, body.eventId);

    await this.prisma.event.update({
      where: {
        eventId: event.eventId,
      },
      data: {
        athlete: {
          disconnect: true,
        },
      },
    });

    if (event.type === 'TRAINING') {
      await this.prisma.eventTraining.update({
        where: {
          eventId: event.eventId,
        },
        data: {
          estimatedLoad: null,
        },
      });
    }

    // Retrieve the duplicated event with includes to check for training
    const eventWithIncludes = await this.prisma.event.findUnique({
      where: { eventId: event.eventId },
      include: EVENT_INCLUDES,
    });

    // If training event, check and duplicate associated workout as template
    if (event.type === 'TRAINING' && eventWithIncludes?.training) {
      const originalWorkout = await this.prisma.workout.findUnique({
        where: {
          eventTrainingId: (
            await this.prisma.eventTraining.findUnique({
              where: { eventId: body.eventId },
            })
          )?.eventTrainingId,
        },
        include: WORKOUT_STEPS_INCLUDE,
      });

      if (originalWorkout) {
        // Each zone target names its zone, as the source athlete calls it:
        // the athletes the template is applied to get theirs by that name
        const steps = source?.athleteId
          ? (
              await resolveTargetsForAthlete(
                this.prisma,
                source.athleteId,
                source.training?.sport,
                originalWorkout.steps,
              )
            ).steps
          : originalWorkout.steps;
        await this.prisma.workout.create({
          data: {
            eventTrainingId: eventWithIncludes.training.eventTrainingId,
            steps: {
              create: copySteps(steps),
            },
          },
        });
      }
    }

    const eventTemplate = await this.prisma.eventTemplate.create({
      data: {
        userId: user.userId,
        eventId: event.eventId,
        folderId: body.folderId,
        clubId,
      },
    });

    return eventTemplate;
  }

  async deleteEventTemplate(
    user: AuthUser,
    eventTemplateId: EventTemplate['eventTemplateId'],
  ) {
    const eventTemplate = await this.prisma.eventTemplate.findUnique({
      where: {
        eventTemplateId: eventTemplateId,
      },
    });

    await requireLibraryItem(this.prisma, user.userId, eventTemplate, 'edit');

    await this.prisma.eventTemplate.delete({
      where: {
        eventTemplateId: eventTemplateId,
      },
    });
  }

  async updateEventTemplate(
    user: AuthUser,
    eventTemplateId: EventTemplate['eventTemplateId'],
    data: { folderId?: number | null },
  ) {
    const eventTemplate = await this.prisma.eventTemplate.findUnique({
      where: {
        eventTemplateId: eventTemplateId,
      },
    });

    await requireLibraryItem(this.prisma, user.userId, eventTemplate, 'edit');
    await this.assertFolderIn(
      data.folderId,
      eventTemplate!.userId,
      eventTemplate!.clubId,
    );

    const updated = await this.prisma.eventTemplate.update({
      where: {
        eventTemplateId: eventTemplateId,
      },
      data: {
        folderId: data.folderId,
      },
      include: {
        event: {
          include: EVENT_INCLUDES,
        },
        folder: true,
      },
    });

    return {
      ...updated,
      event: this.eventService.prismaEventToEvent(updated.event),
    };
  }

  /**
   * Create an event from a template with specific dates and athlete
   * POST /api/event-template/:templateId/use
   */
  async useEventTemplate(
    user: AuthUser,
    eventTemplateId: EventTemplate['eventTemplateId'],
    dto: { startDate: Date; endDate: Date; athleteId?: number | null },
  ) {
    // Get the template
    const template = await this.prisma.eventTemplate.findUnique({
      where: {
        eventTemplateId: eventTemplateId,
      },
      include: {
        event: {
          include: EVENT_INCLUDES,
        },
      },
    });

    // The user's own templates, and those of the clubs they coach in
    await requireLibraryItem(this.prisma, user.userId, template, 'use');
    if (!template) throw new NotFoundException('Event template not found');

    if (!template.event) {
      throw new NotFoundException('Template event not found');
    }

    const templateEvent = template.event;

    // The template is the caller's; the calendar it goes into must be one
    // they may plan in, as for any new event. Checked before any write.
    const athleteId = dto.athleteId ?? user.athlete?.athleteId;
    if (!athleteId) {
      throw new BadRequestException('athleteId is required');
    }
    const ability = await this.abilities.getFor({ user });
    if (
      !ability.can('create', subject('Event', { athleteId } as PrismaEvent))
    ) {
      throw new ForbiddenException('You are not allowed to create this event');
    }

    // Prepare the event data from template
    const subEntityData: Record<string, unknown> = {
      ...templateEvent[
        templateEvent.type.toLocaleLowerCase() as Lowercase<Event['type']>
      ],
    };

    // Remove IDs and relations
    delete subEntityData.eventTrainingId;
    delete subEntityData.eventCompetitionId;
    delete subEntityData.eventNoteId;
    delete subEntityData.eventActivityId;
    delete subEntityData.eventId;
    delete subEntityData.relatedActivityId;
    delete subEntityData.relatedActivity;

    // Remove workout and estimatedLoad - will be duplicated/calculated separately
    if (templateEvent.type === 'TRAINING') {
      delete subEntityData.workout;
      delete subEntityData.estimatedLoad; // Don't copy estimatedLoad from template
      delete subEntityData.doneAt;
      delete subEntityData.doneDuration;
      delete subEntityData.doneRpe;
      delete subEntityData.doneNote;
    }

    const templateWorkout =
      templateEvent.type === 'TRAINING' && templateEvent.training?.workout
        ? await this.prisma.workout.findUnique({
            where: { eventTrainingId: templateEvent.training.eventTrainingId },
            include: WORKOUT_STEPS_INCLUDE,
          })
        : null;
    // The template names its zones; the athlete gets their own zones of
    // those names, or nothing is written
    const steps = templateWorkout
      ? await resolveStepsOrRefuse(
          this.prisma,
          athleteId,
          templateEvent.training?.sport,
          templateWorkout.steps,
          // The caller's own template on their own calendar is their plan
          athleteId === user.athlete?.athleteId
            ? OWN_SESSION
            : copiedFrom(null),
        )
      : null;

    const { newEvent, workoutId } = await this.prisma.$transaction(
      async (tx) => {
        const created = await tx.event.create({
          data: {
            startDate: dto.startDate,
            endDate: dto.endDate,
            name: templateEvent.name,
            type: templateEvent.type,
            athleteId,
            createdById: user.userId,
            [templateEvent.type.toLocaleLowerCase()]: {
              create: subEntityData,
            },
          },
          include: EVENT_INCLUDES,
        });
        const workout =
          steps && created.training
            ? await tx.workout.create({
                data: {
                  eventTrainingId: created.training.eventTrainingId,
                  steps: { create: copySteps(steps) },
                },
              })
            : null;
        return { newEvent: created, workoutId: workout?.workoutId ?? null };
      },
    );

    // Emit event for workout export sync if within 7 days
    if (workoutId && newEvent.athleteId && newEvent.training) {
      this.eventService.emitWorkoutPlannedChanged(
        newEvent.eventId,
        newEvent.athleteId,
        workoutId,
        newEvent.startDate,
        newEvent.training.sport,
      );
    }

    // Compute training load or schedule AI estimation for created training events
    if (
      newEvent.type === 'TRAINING' &&
      newEvent.training &&
      newEvent.athleteId
    ) {
      const isFuture = newEvent.startDate > startOfDay(new Date());
      await this.eventService.computeAndApplyPlannedTrainingLoad(
        newEvent.eventId,
        newEvent.athleteId,
        newEvent.training.eventTrainingId,
        isFuture,
      );
    }

    // Return the complete event
    return this.eventService.getEventById(user, newEvent.eventId);
  }
}
