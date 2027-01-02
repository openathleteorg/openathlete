import { subject } from '@casl/ability';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  ActivitySegment,
  Event,
  EventActivity,
  EventCompetition,
  EventNote,
  EventTraining,
  EventType,
  Prisma,
} from '@openathlete/database';
import {
  ActivityStream,
  CompetitionByRefQuery,
  CreateEventDto,
  DuplicateWorkoutDto,
  EVENT_TYPE,
  EventSearchResult,
  MarkSessionDoneDto,
  ReorderWorkoutStepsDto,
  SPORT_TYPE,
  SeasonEvent,
  UpdateEventDto,
  createWorkoutSchema,
  mapPrismaWorkoutToDto,
  mapWorkoutDtoToPrisma,
  readRecordingMetadata,
  startOfDay,
  supportsCyclingAnalysis,
  torqueStream,
  updateWorkoutSchema,
  wbalStream,
} from '@openathlete/shared';

import {
  ActivityFeedbackCompletedEvent,
  ActivityImportedEvent,
  WorkoutPlannedChangedEvent,
} from 'src/events';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { readableAthleteIds } from 'src/modules/auth/services/casl-ability.factory';
import { accessibleBy } from 'src/modules/auth/services/casl-prisma';
import { CalendarWebSocketService } from 'src/modules/calendar/services/calendar-websocket.service';
import { MessageThreadService } from 'src/modules/messages/services/message-thread.service';
import { MessageService } from 'src/modules/messages/services/message.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { QueueService } from 'src/modules/queue/queue.service';
import { ActivityFileService } from 'src/modules/stored-files/activity-file.service';

import { CoachActivityNoticeEvent } from '../../../events/coach-activity-notice.event';
import { ProviderExportService } from '../../providers-sync/export.service';
import { TrainingLoadEstimationService } from '../../queue/services/training-load-estimation.service';
import { fitFileName } from '../helpers/activity-file-name';
import { activityToFit } from '../helpers/activity-fit';
import {
  activityToGpx,
  garminSourceLabel,
  gpxFileName,
} from '../helpers/activity-gpx';
import { reductActivityStreamToResolution } from '../helpers/activity-stream';
import { OWN_SESSION, resolveStepsOrRefuse } from '../helpers/athlete-targets';
import {
  ensurePrimaryEquipmentPivot,
  primaryEquipmentId,
  setActivityEquipment,
} from '../helpers/equipment-assignment';
import { STREAM_SELECT, readStream } from '../helpers/stored-stream';
import {
  PLANNED_LOAD_METRICS,
  PlannedWorkoutStep,
  activityDayStart,
  estimatePlannedSessionTrimp,
  getHeartRateProfile,
} from '../helpers/training-load';
import { routeCopy } from '../helpers/training-route';
import { copyableBy } from './event-copy';
import { CALENDAR_EVENT_INCLUDES, EVENT_INCLUDES } from './event-includes';
import { WbalService } from './wbal.service';
import { WorkoutService } from './workout.service';

type ComparableStep = PlannedWorkoutStep & {
  stepType?: string | null;
  repeatBlock?: {
    repetitions: number;
    childSteps?: ComparableStep[];
  } | null;
};

function normalizeStepForLoadComparison(step: ComparableStep): unknown {
  return {
    stepType: step.stepType ?? 'STEADY',
    durationType: step.durationType ?? 'OPEN',
    durationValue: step.durationValue ?? null,
    targets: (step.targets ?? []).map((target) => ({
      targetType: target.targetType,
      targetMin: target.targetMin ?? null,
      targetMax: target.targetMax ?? null,
      targetValue: target.targetValue ?? null,
      metricType: target.metricType ?? null,
    })),
    repeatBlock:
      step.repeatBlock && step.repeatBlock.childSteps?.length
        ? {
            repetitions: step.repeatBlock.repetitions,
            childSteps: step.repeatBlock.childSteps.map(
              normalizeStepForLoadComparison,
            ),
          }
        : null,
  };
}

const SEARCH_RESULTS_LIMIT = 20;

@Injectable()
export class EventService {
  private readonly logger = new Logger(EventService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    private eventEmitter: EventEmitter2,
    private messageThreadService: MessageThreadService,
    private messageService: MessageService,
    private readonly providerExportService: ProviderExportService,
    private readonly wbalService: WbalService,
    @Inject(forwardRef(() => WorkoutService))
    private workoutService: WorkoutService,
    @Optional()
    @Inject(forwardRef(() => TrainingLoadEstimationService))
    private trainingLoadEstimationService?: TrainingLoadEstimationService,
    @Optional()
    private readonly calendarWebSocketService?: CalendarWebSocketService,
    @Optional()
    private readonly queueService?: QueueService,
    @Optional()
    private readonly activityFiles?: ActivityFileService,
  ) {}

  public prismaEventToEvent(
    event: Event & {
      competition: EventCompetition | null;
      training: EventTraining | null;
      note: EventNote | null;
      questionnaire?: {
        questionnaireId: number;
        clubId: number | null;
        answeredAt: Date | null;
        score: number | null;
      } | null;
      activity:
        | (Omit<
            EventActivity,
            | 'stream'
            | 'recordsVersion'
            | 'gapVersion'
            | 'intensityVersion'
            | 'loadBucketingVersion'
            | 'intensitySeconds'
            | 'efficiencyFactor'
            | 'decouplingPercent'
            | 'flatSpeedPerWatt'
            | 'powerEfficiencyFactor'
            | 'originalStream'
            | 'originalSummary'
          > & {
            segments?: ActivitySegment[];
            trainingLoadEntries?: Array<{ value: number }>;
            feedbackQuestions?: Array<{
              activityFeedbackQuestionId: number;
              questionText: string;
              qcmOptions: unknown;
              answerText: string | null;
              createdAt: Date;
              updatedAt: Date;
            }>;
          })
        | null;
    },
  ) {
    const { competition, training, note, questionnaire, activity, ...rest } =
      event;
    const { trainingLoadEntries, ...activityFields } = activity ?? {};

    return {
      ...rest,
      ...(training ? { ...training } : {}),
      ...(competition ? { ...competition } : {}),
      ...(note ? { ...note } : {}),
      ...(questionnaire
        ? {
            questionnaireId: questionnaire.questionnaireId,
            answeredAt: questionnaire.answeredAt,
            score: questionnaire.score,
          }
        : {}),
      ...(activity
        ? {
            ...activityFields,
            recordingMetadata: readRecordingMetadata(
              activity.recordingMetadata,
            ),
            // Null until the activity is processed
            trainingLoad: trainingLoadEntries?.length
              ? trainingLoadEntries.reduce((sum, entry) => sum + entry.value, 0)
              : null,
          }
        : {}),
    };
  }

  async getMyEvents(
    user: AuthUser,
    isCoach: boolean,
    athleteId?: number,
    startDate?: Date,
    endDate?: Date,
    calendarSummary = false,
  ) {
    if (isCoach) {
      user.athlete = null;

      if (athleteId) {
        user.coachAthletes = user.coachAthletes?.filter(
          (athlete) => athlete.athleteId === athleteId,
        );
      }
    } else {
      user.coachAthletes = undefined;
    }

    return this.getEventsOfAthlete(
      user,
      startDate,
      endDate,
      calendarSummary,
    ).then((events) => events.map((e) => this.prismaEventToEvent(e)));
  }

  async getUpcomingCompetitions(
    user: AuthUser,
    isCoach: boolean,
    athleteId?: number,
  ) {
    if (isCoach) {
      user.athlete = null;

      if (athleteId) {
        user.coachAthletes = user.coachAthletes?.filter(
          (athlete) => athlete.athleteId === athleteId,
        );
      }
    } else {
      user.coachAthletes = undefined;
    }

    const ability = await this.abilities.getFor({ user });
    const now = startOfDay(new Date());

    const events = await this.prisma.event.findMany({
      where: {
        AND: [
          accessibleBy(ability, 'read').Event,
          { athleteId: { in: readableAthleteIds(user) } },
          {
            type: EVENT_TYPE.COMPETITION,
          },
          {
            startDate: {
              gte: now,
            },
          },
        ],
      },
      include: EVENT_INCLUDES,
      orderBy: {
        startDate: 'asc',
      },
    });

    return events.map((e) => this.prismaEventToEvent(e));
  }

  /** Activities whose name contains the text, for the finder */
  async searchActivities(
    user: AuthUser,
    text: string,
  ): Promise<EventSearchResult[]> {
    const ability = await this.abilities.getFor({ user });
    const events = await this.prisma.event.findMany({
      where: {
        AND: [
          accessibleBy(ability, 'read').Event,
          { athleteId: { in: readableAthleteIds(user) } },
          { type: EVENT_TYPE.ACTIVITY },
          { name: { contains: text, mode: 'insensitive' } },
        ],
      },
      select: {
        eventId: true,
        name: true,
        startDate: true,
        athleteId: true,
        activity: { select: { sport: true } },
        athlete: {
          select: { user: { select: { firstName: true, lastName: true } } },
        },
      },
      orderBy: { startDate: 'desc' },
      take: SEARCH_RESULTS_LIMIT,
    });

    return events.flatMap((event) => {
      if (!event.activity || !event.athleteId) return [];
      const owner = event.athlete?.user;
      return [
        {
          eventId: event.eventId,
          name: event.name,
          startDate: event.startDate,
          sport: event.activity.sport as SPORT_TYPE,
          athleteId: event.athleteId,
          athleteName:
            `${owner?.firstName ?? ''} ${owner?.lastName ?? ''}`.trim(),
        },
      ];
    });
  }

  /**
   * Planned sessions, races and activities of one athlete between two
   * dates, reduced to what the season view sums up.
   */
  async getSeasonEvents(
    user: AuthUser,
    startDate: Date,
    endDate: Date,
    athleteId?: number,
  ): Promise<SeasonEvent[]> {
    const targetAthleteId = athleteId ?? user.athlete?.athleteId;
    if (!targetAthleteId) {
      throw new BadRequestException('athleteId is required');
    }
    const ability = await this.abilities.getFor({ user });
    const goals = {
      select: {
        sport: true,
        goalDuration: true,
        goalDistance: true,
        relatedActivityId: true,
      },
    };
    const events = await this.prisma.event.findMany({
      where: {
        AND: [
          accessibleBy(ability, 'read').Event,
          { athleteId: targetAthleteId },
          { type: { in: ['TRAINING', 'COMPETITION', 'ACTIVITY'] } },
          { startDate: { gte: startDate, lte: endDate } },
        ],
      },
      select: {
        eventId: true,
        type: true,
        name: true,
        startDate: true,
        training: { select: { ...goals.select, doneAt: true } },
        competition: { select: { ...goals.select, priority: true } },
        activity: { select: { sport: true, movingTime: true, distance: true } },
      },
      orderBy: { startDate: 'asc' },
    });

    return events.map((event) => {
      const planned = event.training ?? event.competition;
      return {
        eventId: event.eventId,
        type: event.type as SeasonEvent['type'],
        name: event.name,
        startDate: event.startDate,
        sport: (planned?.sport ?? event.activity?.sport) as SPORT_TYPE,
        plannedSeconds: planned?.goalDuration ?? null,
        plannedMeters: planned?.goalDistance ?? null,
        doneSeconds: event.activity?.movingTime ?? null,
        doneMeters: event.activity?.distance ?? null,
        done: Boolean(planned?.relatedActivityId || event.training?.doneAt),
        priority: (event.competition?.priority ??
          null) as SeasonEvent['priority'],
      };
    });
  }

  async getEventById(user: AuthUser, eventId: Event['eventId']) {
    const ability = await this.abilities.getFor({ user });

    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: eventId }, accessibleBy(ability, 'read').Event],
      },
      include: EVENT_INCLUDES,
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    const plannedSession = event.activity
      ? await this.getPlannedSessionOf(event.activity.eventActivityId)
      : null;
    const originalFileFormat = event.activity
      ? await this.activityFiles?.formatOf(eventId)
      : null;
    return {
      ...this.prismaEventToEvent(event),
      ...(plannedSession ? { plannedSession } : {}),
      ...(originalFileFormat ? { originalFileFormat } : {}),
    };
  }

  /**
   * The GPS track of an activity as a GPX file, for whoever may read the
   * activity. Any activity with GPS has one, whatever it was imported from.
   */
  async getEventGpx(user: AuthUser, eventId: Event['eventId']) {
    const ability = await this.abilities.getFor({ user });
    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId }, accessibleBy(ability, 'read').Event],
      },
      select: {
        name: true,
        startDate: true,
        activity: {
          select: {
            sport: true,
            ...STREAM_SELECT,
            provider: true,
            deviceName: true,
          },
        },
      },
    });
    if (!event) {
      throw new NotFoundException('Event not found');
    }
    const stream = event.activity && (await readStream(event.activity));
    const gpx =
      event.activity && stream
        ? activityToGpx(
            {
              ...event,
              sport: event.activity.sport,
              // Garmin's brand guidelines: its data names it as its source
              source:
                event.activity.provider === 'GARMIN'
                  ? garminSourceLabel(event.activity.deviceName)
                  : null,
            },
            stream,
          )
        : null;
    if (!gpx) {
      throw new NotFoundException('No GPS track for this activity');
    }
    return { content: gpx, fileName: gpxFileName(event) };
  }

  /**
   * The recording of an activity as a FIT file, for whoever may read the
   * activity: the format analysis tools such as WKO import. Any activity
   * with a time stream has one, with or without GPS.
   */
  async getEventFit(user: AuthUser, eventId: Event['eventId']) {
    const ability = await this.abilities.getFor({ user });
    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId }, accessibleBy(ability, 'read').Event],
      },
      select: {
        name: true,
        startDate: true,
        endDate: true,
        activity: {
          select: {
            sport: true,
            ...STREAM_SELECT,
            provider: true,
            deviceName: true,
            distance: true,
            movingTime: true,
            elevationGain: true,
            averageSpeed: true,
            maxSpeed: true,
            averageCadence: true,
            maxWatts: true,
            weightedAverageWatts: true,
            kilojoules: true,
            rpe: true,
            averageHeartrate: true,
            maxHeartrate: true,
            averageWatts: true,
          },
        },
      },
    });
    if (!event) {
      throw new NotFoundException('Event not found');
    }
    const { activity } = event;
    const stream = activity && (await readStream(activity));
    const fit =
      activity && stream
        ? activityToFit(
            {
              ...activity,
              startDate: event.startDate,
              endDate: event.endDate,
              sport: activity.sport as SPORT_TYPE,
              // Garmin's brand guidelines: its data names it as its source
              garminDevice:
                activity.provider === 'GARMIN'
                  ? { name: activity.deviceName }
                  : null,
            },
            stream,
          )
        : null;
    if (!fit) {
      throw new NotFoundException('No recording for this activity');
    }
    return { content: Buffer.from(fit), fileName: fitFileName(event) };
  }

  /**
   * The file an activity was imported from, byte for byte, for whoever may
   * read the activity. Only when the instance kept it.
   */
  async getEventOriginalFile(user: AuthUser, eventId: Event['eventId']) {
    const ability = await this.abilities.getFor({ user });
    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId }, accessibleBy(ability, 'read').Event],
      },
      select: { name: true, startDate: true },
    });
    if (!event || !this.activityFiles) {
      throw new NotFoundException('Event not found');
    }
    const { body, format, size } = await this.activityFiles.open(eventId);
    // Apart from the FIT and GPX the app writes itself
    const fileName = fitFileName(event).replace(
      /\.fit$/,
      `-original.${format.toLowerCase()}`,
    );
    return { body, size, fileName };
  }

  /**
   * The training or race an activity was linked to, with its workout, so
   * the activity can show how it went against the plan. Only read for one
   * activity: calendar lists don't carry workouts for every activity.
   */
  private async getPlannedSessionOf(eventActivityId: number) {
    const training = await this.prisma.eventTraining.findUnique({
      where: { relatedActivityId: eventActivityId },
      select: {
        eventId: true,
        objectives: true,
        goalDuration: true,
        goalDistance: true,
        event: { select: { name: true } },
        workout: EVENT_INCLUDES.training.include.workout,
      },
    });
    if (training) {
      const { event, workout, ...goals } = training;
      return {
        type: EVENT_TYPE.TRAINING,
        name: event.name,
        ...goals,
        workout: workout ?? undefined,
      };
    }

    const competition = await this.prisma.eventCompetition.findUnique({
      where: { relatedActivityId: eventActivityId },
      select: {
        eventId: true,
        goalDuration: true,
        goalDistance: true,
        event: { select: { name: true } },
      },
    });
    if (!competition) return null;
    const { event, ...goals } = competition;
    return {
      type: EVENT_TYPE.COMPETITION,
      name: event.name,
      ...goals,
      workout: undefined,
    };
  }

  /**
   * The race an athlete already has from a site, found by the site's slug
   * and its id there; null when they don't have it or can't see it. Without
   * athleteId, the user's own calendar.
   */
  async findCompetitionByRef(user: AuthUser, query: CompetitionByRefQuery) {
    const athleteId = query.athleteId ?? user.athlete?.athleteId;
    if (!athleteId) return null;
    const ability = await this.abilities.getFor({ user });
    const event = await this.prisma.event.findFirst({
      where: {
        AND: [
          accessibleBy(ability, 'read').Event,
          {
            athleteId,
            type: EventType.COMPETITION,
            competition: { source: query.source, externalId: query.ref },
          },
        ],
      },
      include: EVENT_INCLUDES,
      orderBy: { eventId: 'asc' },
    });
    return event ? this.prismaEventToEvent(event) : null;
  }

  async getEventsOfAthlete(
    user: AuthUser,
    startDate?: Date,
    endDate?: Date,
    calendarSummary = false,
  ) {
    const ability = await this.abilities.getFor({ user });

    // Build date filter if dates are provided
    const dateFilter =
      startDate && endDate
        ? {
            OR: [
              // Event starts within the range
              {
                startDate: {
                  gte: startDate,
                  lte: endDate,
                },
              },
              // Event ends within the range
              {
                endDate: {
                  gte: startDate,
                  lte: endDate,
                },
              },
              // Event spans across the range
              {
                AND: [
                  { startDate: { lte: startDate } },
                  { endDate: { gte: endDate } },
                ],
              },
            ],
          }
        : {};

    return this.prisma.event.findMany({
      where: {
        AND: [
          accessibleBy(ability, 'read').Event,
          { athleteId: { in: readableAthleteIds(user) } },
          // Implied by every case of the range: bounds the index scan
          startDate && endDate ? { startDate: { lte: endDate } } : {},
          dateFilter,
        ],
      },
      include: calendarSummary ? CALENDAR_EVENT_INCLUDES : EVENT_INCLUDES,
    });
  }

  async createEvent(user: AuthUser, data: CreateEventDto) {
    const ability = await this.abilities.getFor({ user });

    const workout = data.type === 'TRAINING' ? data.workout : undefined;

    const { type, endDate, startDate, name, athleteId, ...rest } = data;

    // Remove workout from rest if it exists (it shouldn't be passed to Prisma create)
    if ('workout' in rest) {
      delete rest.workout;
    }

    const finalAthleteId = athleteId || user?.athlete?.athleteId;

    if (!finalAthleteId) {
      throw new BadRequestException('athleteId is required');
    }
    if (type === EVENT_TYPE.ACTIVITY) {
      // Activities need their recorded figures: ManualActivityService
      throw new BadRequestException('Activities are not created here');
    }

    if (
      !ability.can(
        'create',
        subject('Event', { athleteId: finalAthleteId } as Event),
      )
    ) {
      throw new ForbiddenException('You are not allowed to create this event');
    }

    // A race sent twice by the same site: the athlete updates the first one
    if (
      data.type === EVENT_TYPE.COMPETITION &&
      data.source &&
      data.externalId
    ) {
      const existing = await this.prisma.event.findFirst({
        where: {
          athleteId: finalAthleteId,
          type: EventType.COMPETITION,
          competition: { source: data.source, externalId: data.externalId },
        },
        select: { eventId: true },
      });
      if (existing) {
        throw new ConflictException({
          message: 'This race is already in the calendar',
          eventId: existing.eventId,
        });
      }
    }

    // Checked before anything is written: a refused workout must not leave
    // its session behind, empty
    const parsedWorkout =
      type === 'TRAINING' && workout
        ? createWorkoutSchema.safeParse({ steps: workout.steps || [] })
        : null;
    if (parsedWorkout && !parsedWorkout.success) {
      throw new BadRequestException(parsedWorkout.error.format());
    }
    const stepsForCreate =
      parsedWorkout?.success && data.type === EVENT_TYPE.TRAINING
        ? await resolveStepsOrRefuse(
            this.prisma,
            finalAthleteId,
            data.sport,
            parsedWorkout.data.steps,
            OWN_SESSION,
          )
        : null;

    const created = await this.prisma.event.create({
      data: {
        athleteId: finalAthleteId,
        createdById: user.userId,
        startDate,
        endDate,
        name,
        type,
        [type.toLocaleLowerCase()]: {
          create:
            data.type === EVENT_TYPE.QUESTIONNAIRE
              ? await this.questionnairePlacement(
                  user,
                  data.questionnaireId,
                  finalAthleteId,
                )
              : rest,
        },
      },
      include: EVENT_INCLUDES,
    });

    if (stepsForCreate && created.training) {
      const workoutData = await this.prisma.workout.create({
        data: {
          eventTrainingId: created.training.eventTrainingId,
          ...mapWorkoutDtoToPrisma({ steps: stepsForCreate }),
        },
        include: {
          steps: {
            include: {
              targets: true,
              repeatBlock: {
                include: {
                  childSteps: {
                    include: { targets: true },
                    orderBy: { orderIndex: 'asc' },
                  },
                },
              },
            },
            orderBy: { orderIndex: 'asc' },
          },
        },
      });

      // Emit event for workout export sync if within 7 days
      this.emitWorkoutPlannedChanged(
        created.eventId,
        finalAthleteId,
        workoutData.workoutId,
        created.startDate,
        created.training.sport,
      );
    }

    // Compute training load or schedule AI estimation for training events
    if (type === 'TRAINING' && created.training) {
      const isFuture = created.startDate > startOfDay(new Date());
      await this.computeAndApplyPlannedTrainingLoad(
        created.eventId,
        finalAthleteId,
        created.training.eventTrainingId,
        isFuture,
      );
    }

    if (created.type === 'ACTIVITY')
      this.eventEmitter.emit(
        CoachActivityNoticeEvent.SLUG,
        new CoachActivityNoticeEvent({
          eventId: created.eventId,
          kind: 'ACTIVITY',
          deliveryKey: `import:${created.eventId}`,
        }),
      );
    return this.getEventById(user, created.eventId);
  }

  /**
   * What a questionnaire placed in a calendar links to. Only its author
   * places it; placed for a club's athlete, the club's coaches of that
   * athlete read the answers too.
   */
  private async questionnairePlacement(
    user: AuthUser,
    questionnaireId: number,
    athleteId: number,
  ): Promise<Prisma.EventQuestionnaireUncheckedCreateWithoutEventInput> {
    const questionnaire = await this.prisma.questionnaire.findFirst({
      where: { questionnaireId, coachUserId: user.userId, archivedAt: null },
      select: { questionnaireId: true },
    });
    if (!questionnaire) {
      throw new NotFoundException('Questionnaire not found');
    }
    const links = await this.prisma.coachAthlete.findMany({
      where: { userId: user.userId, athleteId },
      select: { clubId: true },
      orderBy: { createdAt: 'asc' },
    });
    // The coach's own athlete, even when also in one of their clubs
    const clubId = links.some((link) => link.clubId === null)
      ? null
      : (links[0]?.clubId ?? null);
    return { questionnaireId, clubId };
  }

  /**
   * Computes the deterministic training load for a planned session upon creation
   * or update. If deterministic estimation is not possible (e.g. structured
   * workout with power or open steps, or paces without the athlete's VMA or
   * threshold pace), enqueues an AI estimation job if the session is in the
   * future.
   */
  async computeAndApplyPlannedTrainingLoad(
    eventId: number,
    athleteId: number,
    eventTrainingId: number,
    isFuture: boolean,
  ): Promise<number | null> {
    try {
      const [event, latest] = await Promise.all([
        this.prisma.event.findUnique({
          where: { eventId },
          include: {
            training: {
              include: {
                workout: {
                  include: {
                    steps: {
                      include: {
                        targets: true,
                        repeatBlock: {
                          include: {
                            childSteps: {
                              include: { targets: true },
                              orderBy: { orderIndex: 'asc' },
                            },
                          },
                        },
                      },
                      orderBy: { orderIndex: 'asc' },
                    },
                  },
                },
              },
            },
            athlete: {
              include: {
                user: { select: { gender: true } },
                trainingZones: { include: { values: true } },
              },
            },
          },
        }),
        Promise.all(
          PLANNED_LOAD_METRICS.map((type) =>
            this.prisma.athleteMetric.findFirst({
              where: { athleteId, type },
              orderBy: { date: 'desc' },
            }),
          ),
        ),
      ]);

      if (!event?.training || !event.athlete) {
        return null;
      }

      const profile = getHeartRateProfile(
        PLANNED_LOAD_METRICS.flatMap((type, index) => {
          const metric = latest[index];
          return metric ? [{ type, value: metric.value }] : [];
        }),
        event.athlete.user.gender,
      );

      let estimate = estimatePlannedSessionTrimp({
        goalDuration: event.training.goalDuration,
        goalRpe: event.training.goalRpe,
        sport: event.training.sport,
        workout: event.training.workout,
        zones: event.athlete.trainingZones,
        profile,
      });

      if (!estimate) {
        if (isFuture && this.trainingLoadEstimationService) {
          const scheduled =
            await this.trainingLoadEstimationService.scheduleEstimation(
              eventId,
              eventTrainingId,
              athleteId,
            );
          if (scheduled) {
            return null;
          }
        }
        estimate = estimatePlannedSessionTrimp({
          goalDuration: event.training.goalDuration,
          goalRpe: event.training.goalRpe,
          profile,
        });
      }

      if (estimate) {
        await this.prisma.eventTraining.update({
          where: { eventTrainingId },
          data: { estimatedLoad: estimate.value },
        });
        this.logger.log(
          `✨ Training load estimated for event ${eventId}: ${estimate.value} TRIMP (${estimate.method})`,
        );
        this.calendarWebSocketService?.notifyTrainingLoadEstimationCompleted(
          eventId,
          athleteId,
          estimate.value,
        );
        if (this.trainingLoadEstimationService) {
          await this.trainingLoadEstimationService.cancelEstimation(eventId);
        }
        return estimate.value;
      }

      if (event.training.estimatedLoad !== null) {
        await this.prisma.eventTraining.update({
          where: { eventTrainingId },
          data: { estimatedLoad: null },
        });
        this.calendarWebSocketService?.notifyTrainingLoadEstimationCompleted(
          eventId,
          athleteId,
          null,
        );
      }
      return null;
    } catch (error) {
      this.logger.error(
        `Failed to compute planned training load for event ${eventId}: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return null;
    }
  }

  private shouldRecomputePlannedTrainingLoad(
    previous: {
      estimatedLoad: number | null;
      sport: string;
      goalDuration: number | null;
      goalRpe: number | null;
      workout?: { steps?: ComparableStep[] } | null;
    },
    data: UpdateEventDto,
  ): boolean {
    if (previous.estimatedLoad === null) {
      return true;
    }
    if (
      'sport' in data &&
      data.sport !== undefined &&
      data.sport !== previous.sport
    ) {
      return true;
    }
    if (
      'goalDuration' in data &&
      data.goalDuration !== undefined &&
      data.goalDuration !== previous.goalDuration
    ) {
      return true;
    }
    if (
      'goalRpe' in data &&
      data.goalRpe !== undefined &&
      data.goalRpe !== previous.goalRpe
    ) {
      return true;
    }
    if ('workout' in data && data.workout !== undefined) {
      if (data.workout === null) {
        return (previous.workout?.steps?.length ?? 0) > 0;
      }
      if (data.workout.steps !== undefined) {
        const previousSteps = (previous.workout?.steps ?? []).map(
          normalizeStepForLoadComparison,
        );
        const nextSteps = (data.workout.steps as ComparableStep[]).map(
          normalizeStepForLoadComparison,
        );
        if (JSON.stringify(previousSteps) !== JSON.stringify(nextSteps)) {
          return true;
        }
      }
    }
    return false;
  }

  emitWorkoutPlannedChanged(
    eventId: number,
    athleteId: number,
    workoutId: number | null,
    startDate: Date,
    sport: string,
  ) {
    // The full start instant: its day depends on the athlete's time zone
    this.eventEmitter.emit(
      WorkoutPlannedChangedEvent.SLUG,
      new WorkoutPlannedChangedEvent({
        eventId,
        athleteId,
        workoutId: workoutId ?? null,
        startDate,
        sport,
      }),
    );
  }

  async updateEvent(
    user: AuthUser,
    eventId: Event['eventId'],
    data: UpdateEventDto,
  ) {
    const ability = await this.abilities.getFor({ user });

    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: eventId }, accessibleBy(ability, 'update').Event],
      },
      include: EVENT_INCLUDES,
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    const isTemplate = Boolean(
      await this.prisma.eventTemplate.findUnique({
        where: { eventId: eventId },
      }),
    );

    const workout =
      data.type === EVENT_TYPE.TRAINING ? data.workout : undefined;

    const {
      type,
      startDate,
      endDate: requestedEndDate,
      name,
      athleteId,
      ...rest
    } = data;
    let endDate = requestedEndDate;
    // Stashed equipment assignment, applied once the event update succeeded
    let equipmentAssignment: number[] | undefined;
    // Legacy single-equipment edit: swap ONLY the primary (see below)
    let legacyPrimary: number | null | undefined;

    if ('workout' in rest) {
      delete rest.workout;
    }

    if (event.type === 'ACTIVITY') {
      // An activity lasts what was recorded: moving it keeps its duration
      if (startDate && !endDate) {
        endDate = new Date(
          startDate.getTime() +
            (event.endDate.getTime() - event.startDate.getTime()),
        );
      }
      // equipmentIds (every piece carried) replaces the whole assignment and
      // wins over the legacy equipmentId slot; the legacy slot alone swaps
      // ONLY the primary — the other pieces the activity carries stay
      // attached (#266 review point 1: the web form only knows one slot, and
      // editing it used to wipe chains and cassettes). Ownership of
      // equipmentIds is validated here before the write (#336 minor), and
      // re-checked (deduplicated) by the helper (#266 review point 9).
      if ('equipmentIds' in rest) {
        equipmentAssignment = (rest.equipmentIds as number[] | undefined) ?? [];
        delete rest.equipmentIds;
        // equipmentIds wins — the legacy slot is never written (review N1)
        delete rest.equipmentId;
        // Validate ownership BEFORE the write (#336 minor): setActivityEquipment
        // runs after event.update, so a foreign id would 400 only after the
        // rest of the edit had already persisted
        if (equipmentAssignment.length > 0) {
          const ownedAssignment = await this.prisma.equipment.findMany({
            where: {
              equipmentId: { in: equipmentAssignment },
              athleteId: event.athleteId!,
            },
            select: { equipmentId: true },
          });
          const ownedIds = new Set(ownedAssignment.map((e) => e.equipmentId));
          if (equipmentAssignment.some((id) => !ownedIds.has(id))) {
            throw new BadRequestException(
              "The equipment does not belong to the activity's athlete",
            );
          }
        }
      } else if ('equipmentId' in rest) {
        legacyPrimary = rest.equipmentId as number | null | undefined;
        // Validate ownership BEFORE the column write: the FK only checks
        // existence, and the pivot helper runs after the update — a foreign
        // id must never reach event_activity.equipment_id (#266 review B1)
        if (legacyPrimary != null) {
          const ownedPrimary = await this.prisma.equipment.findFirst({
            where: {
              equipmentId: legacyPrimary,
              athleteId: event.athleteId!,
            },
            select: { equipmentId: true, type: true },
          });
          if (!ownedPrimary) {
            throw new BadRequestException(
              "The equipment does not belong to the activity's athlete",
            );
          }
          if (primaryEquipmentId([ownedPrimary]) === null) {
            throw new BadRequestException(
              'Only a bike or shoes can be the main equipment of an activity',
            );
          }
        }
        // equipmentId stays in `rest`: the normal update sets the column
      }
    }
    // Templates have no athlete: their targets are resolved once applied
    const workoutSteps =
      event.athleteId && workout?.steps
        ? await resolveStepsOrRefuse(
            this.prisma,
            event.athleteId,
            (data.type === EVENT_TYPE.TRAINING ? data.sport : undefined) ??
              event.training?.sport,
            workout.steps,
            OWN_SESSION,
          )
        : workout?.steps;
    const activityMoved =
      event.type === 'ACTIVITY' &&
      !!startDate &&
      startDate.getTime() !== event.startDate.getTime();

    // Check if RPE is being updated on an activity
    const isRpeUpdate =
      event.type === 'ACTIVITY' &&
      'rpe' in rest &&
      rest.rpe !== undefined &&
      rest.rpe !== null;

    const updatedEvent = await this.prisma.event.update({
      where: { eventId: eventId },
      data: {
        startDate,
        endDate,
        name,
        type,
        // Moving or updating its plan later leaves this session as it is now
        ...(event.trainingPlanId && { planModifiedAt: new Date() }),
        ...(type
          ? {
              [type.toLocaleLowerCase()]: {
                update: rest,
              },
            }
          : {}),
      },
    });

    if (
      equipmentAssignment !== undefined &&
      event.activity?.eventActivityId &&
      event.athleteId != null
    ) {
      await setActivityEquipment(
        this.prisma,
        event.athleteId,
        event.activity.eventActivityId,
        equipmentAssignment,
      );
    }
    if (
      legacyPrimary !== undefined &&
      event.activity?.eventActivityId &&
      event.athleteId != null
    ) {
      await ensurePrimaryEquipmentPivot(
        this.prisma,
        event.athleteId,
        event.activity.eventActivityId,
        legacyPrimary,
        // Previous primary (legacy column before this update) so the pivot
        // detaches it instead of leaving it to accrue distance (#336 blocker 2)
        event.activity.equipmentId ?? null,
      );
    }

    // One sync per save: two listeners exporting the same workout at once
    // both create it on the device when it was never exported before
    let workoutSyncEmitted = false;

    // Handle workout updates for training events
    if (event.type === 'TRAINING' && event.training && workout) {
      const existingWorkout = await this.prisma.workout.findUnique({
        where: { eventTrainingId: event.training.eventTrainingId },
      });

      if (existingWorkout) {
        // Update existing workout
        if (workoutSteps) {
          // One nested write runs in a single transaction: if creating the new
          // steps fails, the old ones are kept. Prisma runs the operations in
          // key order, so deleteMany must come before create. Repeat-block
          // child steps go with their parent step through the cascade.
          await this.prisma.workout.update({
            where: { workoutId: existingWorkout.workoutId },
            data: {
              steps: {
                deleteMany: {},
                ...mapWorkoutDtoToPrisma({ steps: workoutSteps }).steps,
              },
            },
            include: {
              steps: {
                include: {
                  targets: true,
                  repeatBlock: {
                    include: {
                      childSteps: {
                        include: { targets: true },
                        orderBy: { orderIndex: 'asc' },
                      },
                    },
                  },
                },
                orderBy: { orderIndex: 'asc' },
              },
            },
          });

          // Emit event for workout export sync if within 7 days (skip for templates)
          if (!isTemplate) {
            this.emitWorkoutPlannedChanged(
              eventId,
              event.athleteId!,
              existingWorkout.workoutId,
              updatedEvent.startDate,
              event.training.sport,
            );
            workoutSyncEmitted = true;
          }
        }
      } else if (workoutSteps && workoutSteps.length > 0) {
        const parsedUpdate = updateWorkoutSchema.safeParse({
          ...workout,
          steps: workoutSteps,
        });
        if (!parsedUpdate.success) {
          throw new BadRequestException(parsedUpdate.error.format());
        }
        const newWorkout = await this.prisma.workout.create({
          data: {
            eventTrainingId: event.training.eventTrainingId,
            ...mapWorkoutDtoToPrisma({ steps: parsedUpdate.data.steps }),
          },
          include: {
            steps: {
              include: {
                targets: true,
                repeatBlock: {
                  include: {
                    childSteps: {
                      include: { targets: true },
                      orderBy: { orderIndex: 'asc' },
                    },
                  },
                },
              },
              orderBy: { orderIndex: 'asc' },
            },
          },
        });

        // Emit event for workout export sync if within 7 days (skip for templates)
        if (!isTemplate) {
          this.emitWorkoutPlannedChanged(
            eventId,
            event.athleteId!,
            newWorkout.workoutId,
            updatedEvent.startDate,
            event.training.sport,
          );
          workoutSyncEmitted = true;
        }
      }
    }

    // Recompute training load or schedule AI estimation for training events (skip for templates)
    if (
      !isTemplate &&
      event.type === 'TRAINING' &&
      event.training &&
      this.shouldRecomputePlannedTrainingLoad(event.training, data)
    ) {
      const isFuture = updatedEvent.startDate > startOfDay(new Date());
      await this.computeAndApplyPlannedTrainingLoad(
        eventId,
        event.athleteId!,
        event.training.eventTrainingId,
        isFuture,
      );
    }

    // If date changed and there's a workout, emit event for new date too
    // (skip for templates, and when the workout sync above already carries
    // the new date)
    if (
      !isTemplate &&
      !workoutSyncEmitted &&
      event.type === 'TRAINING' &&
      event.training?.workout &&
      (startDate || endDate) &&
      event.athleteId
    ) {
      const finalStartDate = startDate ?? event.startDate;
      this.emitWorkoutPlannedChanged(
        eventId,
        event.athleteId,
        event.training.workout.workoutId,
        finalStartDate,
        event.training.sport,
      );
    }

    // Records and daily loads are dated by the activity
    if (!isTemplate && activityMoved && event.activity) {
      await this.prisma.record.updateMany({
        where: { eventActivityId: event.activity.eventActivityId },
        data: { date: startDate },
      });
    }

    // Records, pace and load depend on the sport: process the activity again,
    // without the AI or a notification, as for history
    if (
      !isTemplate &&
      event.activity &&
      'sport' in rest &&
      rest.sport &&
      rest.sport !== event.activity.sport
    ) {
      await this.queueService
        ?.addActivityProcessingJob(
          event.activity.eventActivityId,
          eventId,
          true,
        )
        .catch((error: unknown) =>
          this.logger.warn(
            `Could not reprocess activity ${eventId} after a change of sport: ${String(error)}`,
          ),
        );
    }

    // If RPE was updated on an activity, or it moved to another day, trigger
    // training load recalculation (skip for templates)
    if (!isTemplate && (isRpeUpdate || activityMoved) && event.activity) {
      this.eventEmitter.emit(
        ActivityImportedEvent.SLUG,
        new ActivityImportedEvent({
          eventActivityId: event.activity.eventActivityId,
          eventId: eventId,
        }),
      );
    }

    if (
      event.type === 'ACTIVITY' &&
      event.activity &&
      'description' in rest &&
      rest.description !== undefined
    ) {
      const description = rest.description as string | null;
      const eventActivityId = event.activity.eventActivityId;

      try {
        const existingThread = await this.prisma.messageThread.findUnique({
          where: { eventActivityId: eventActivityId },
          include: {
            messages: {
              orderBy: { createdAt: 'asc' },
              take: 1,
            },
          },
        });

        if (existingThread) {
          const firstMessage = existingThread.messages[0];
          if (firstMessage) {
            await this.messageService.updateMessage(
              user,
              firstMessage.messageId,
              {
                content: description || '',
              },
              false,
            );
          } else if (description) {
            await this.messageService.createMessage(
              user,
              {
                messageThreadId: existingThread.messageThreadId,
                content: description,
              },
              false,
            );
          }
        } else if (description) {
          const eventWithAthlete = await this.prisma.event.findUnique({
            where: { eventId: eventId },
            include: {
              athlete: {
                include: {
                  coachAthletes: {
                    include: {
                      user: true,
                    },
                  },
                },
              },
            },
          });

          if (eventWithAthlete?.athlete) {
            const athlete = eventWithAthlete.athlete;
            const participantUserIds = [
              athlete.userId,
              ...athlete.coachAthletes.map((ca) => ca.userId),
            ];

            const thread = await this.messageThreadService.createThread(user, {
              eventActivityId,
              participantUserIds,
            });

            await this.messageService.createMessage(
              user,
              {
                messageThreadId: thread.messageThreadId,
                content: description,
              },
              false,
            );
          }
        }
      } catch (error) {
        this.logger.error(
          `Error creating/updating comment thread: ${error instanceof Error ? error.message : String(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      }

      if (
        event.type === 'ACTIVITY' &&
        event.activity &&
        isRpeUpdate &&
        description &&
        description.trim() !== ''
      ) {
        const eventActivityId = event.activity.eventActivityId;
        this.eventEmitter.emit(
          ActivityFeedbackCompletedEvent.SLUG,
          new ActivityFeedbackCompletedEvent({
            eventActivityId,
            eventId,
            trigger: 'rpe_comment_updated',
          }),
        );
      }
    }

    if (!isTemplate && event.type === 'ACTIVITY' && event.activity) {
      const changed = (kind: 'RPE' | 'COMMENT') =>
        this.eventEmitter.emit(
          CoachActivityNoticeEvent.SLUG,
          new CoachActivityNoticeEvent({
            eventId,
            kind,
            actorUserId: user.userId,
            deliveryKey: `edit:${eventId}:${updatedEvent.updatedAt.toISOString()}`,
            rpe:
              'rpe' in rest && rest.rpe != null
                ? Math.round(rest.rpe * 10)
                : null,
          }),
        );
      if (
        'rpe' in rest &&
        rest.rpe !== undefined &&
        rest.rpe !== event.activity.rpe
      )
        changed('RPE');
      if (
        'description' in rest &&
        rest.description !== undefined &&
        rest.description !== event.activity.description
      )
        changed('COMMENT');
    }

    // Return the full updated event with all includes
    return this.getEventById(user, eventId);
  }

  async deleteEvent(user: AuthUser, eventId: Event['eventId']) {
    const ability = await this.abilities.getFor({ user });

    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: eventId }, accessibleBy(ability, 'delete').Event],
      },
      select: {
        eventId: true,
        athleteId: true,
        questionnaire: { select: { answeredAt: true } },
      },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }
    // Answers are the athlete's: only they delete them
    if (
      event.questionnaire?.answeredAt &&
      event.athleteId !== user.athlete?.athleteId
    ) {
      throw new ForbiddenException('QUESTIONNAIRE_ANSWERED');
    }

    return this.removeEvent(eventId);
  }

  /**
   * Deletes an event and the rows that depend on it, without access check:
   * for callers that already checked it, or background jobs acting for the
   * athlete (duplicate removal). `notify: false` leaves the calendar refresh
   * to a caller deleting several events.
   */
  async removeEvent(eventId: Event['eventId'], { notify = true } = {}) {
    const event = await this.prisma.event.findUniqueOrThrow({
      where: { eventId },
      include: {
        training: {
          include: { workout: true },
        },
      },
    });

    if (event.training?.workout?.workoutId) {
      await this.providerExportService.deleteExportsForWorkout({
        workoutId: event.training.workout.workoutId,
      });
    }

    // Before the rows: when the bucket fails, the activity stays whole
    await this.activityFiles?.deleteObject(eventId);

    const deletedEvent = await this.prisma.$transaction(
      async (tx) => {
        // Workouts belong to the event's training (eventTrainingId is not the
        // event id); deleting the training cascades to them
        await tx.providerWorkoutExport.deleteMany({
          where: { workout: { eventTraining: { eventId } } },
        });
        await tx.eventTraining.deleteMany({
          where: { eventId: eventId },
        });
        await tx.eventCompetition.deleteMany({
          where: { eventId: eventId },
        });
        await tx.eventNote.deleteMany({
          where: { eventId: eventId },
        });
        // Answers cascade
        await tx.eventQuestionnaire.deleteMany({
          where: { eventId: eventId },
        });
        await tx.eventActivityWeather.deleteMany({
          where: { eventActivity: { eventId: eventId } },
        });
        await tx.eventActivityNormalizationFactor.deleteMany({
          where: { normalization: { eventActivity: { eventId: eventId } } },
        });
        await tx.eventActivityNormalization.deleteMany({
          where: { eventActivity: { eventId: eventId } },
        });
        await tx.record.deleteMany({
          where: { eventActivity: { event: { eventId: eventId } } },
        });
        await tx.activityFeedbackQuestion.deleteMany({
          where: { activity: { eventId: eventId } },
        });
        await tx.activityFeedbackEmbedding.deleteMany({
          where: { activity: { eventId: eventId } },
        });
        await tx.eventActivity.deleteMany({
          where: { eventId: eventId },
        });

        return tx.event.delete({
          where: { eventId: eventId },
        });
      },
      { timeout: 30_000 },
    );

    if (event.athleteId && notify) {
      this.calendarWebSocketService?.notifyWeeklyLoadUpdated(event.athleteId, {
        eventId,
        reason: 'event_deleted',
      });
    }

    return deletedEvent;
  }

  async getEventStream(
    user: AuthUser,
    eventId: Event['eventId'],
    resolution: number,
    keys?: (keyof ActivityStream)[],
  ) {
    const ability = await this.abilities.getFor({ user });

    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: eventId }, accessibleBy(ability, 'read').Event],
      },
      include: {
        activity: true,
        athlete: { select: { user: { select: { timeZone: true } } } },
      },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    const activity = await this.prisma.eventActivity.findUnique({
      where: { eventId: eventId },
      select: STREAM_SELECT,
    });

    if (!activity) {
      throw new NotFoundException('Activity not found');
    }

    const stream = await readStream(activity);

    if (!stream) {
      throw new NotFoundException('Stream not found');
    }

    const selectedStreams = keys
      ? keys
      : (Object.keys(stream) as (keyof ActivityStream)[]);

    // W'bal on the fly: derived from `watts` + the athlete's entered CP/W' as of
    // the event date (never stored, D5). Eligible on the pedal-powered cycling
    // sports (gravel and mountain bike included, review non-blocking 3). A
    // failure here must never break the stream response.
    const watts = stream.watts;
    const time = stream.time;
    const athleteId = event.athleteId;
    const sport = event.activity?.sport as unknown as SPORT_TYPE | undefined;
    let wbal: number[] | null = null;
    if (
      selectedStreams.includes('wbal') &&
      sport !== undefined &&
      supportsCyclingAnalysis(sport, 'wbal') &&
      watts &&
      time &&
      athleteId !== null
    ) {
      try {
        // Metrics are dated by the athlete's day, not the UTC one
        const params = await this.wbalService.getParameters(
          athleteId,
          activityDayStart(event.startDate, event.athlete?.user?.timeZone),
        );
        if (params) {
          wbal = wbalStream(watts, params.cp, params.wPrime, time);
        }
      } catch (err) {
        wbal = null;
        this.logger.warn('Wbal stream computation failed:', err);
      }
    }

    // Torque on the fly too: derived from `watts` and `cadence`, never stored
    const torque =
      selectedStreams.includes('torque') &&
      sport !== undefined &&
      supportsCyclingAnalysis(sport, 'torque') &&
      watts &&
      stream.cadence
        ? torqueStream(watts, stream.cadence)
        : null;

    const compressedStreams: Partial<ActivityStream> = {};

    for (const key of selectedStreams) {
      const streamValue =
        key === 'wbal' ? wbal : key === 'torque' ? torque : stream[key];
      if (!streamValue) {
        continue;
      }

      const reduced = reductActivityStreamToResolution(
        streamValue,
        resolution,
        key === 'timerPaused',
      );
      (compressedStreams as Record<string, unknown>)[key] = reduced;
    }

    return compressedStreams as ActivityStream;
  }

  async getEventWeather(user: AuthUser, eventId: Event['eventId']) {
    const ability = await this.abilities.getFor({ user });

    const evt = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: eventId }, accessibleBy(ability, 'read').Event],
      },
      include: { activity: true },
    });

    if (!evt) {
      throw new NotFoundException('Event not found');
    }

    const activity = await this.prisma.eventActivity.findUnique({
      where: { eventId: eventId },
      select: { eventActivityId: true },
    });

    if (!activity) {
      throw new NotFoundException('Activity not found');
    }

    const weather = await this.prisma.eventActivityWeather.findUnique({
      where: { eventActivityId: activity.eventActivityId },
      select: { resolutionM: true, provider: true, samples: true },
    });

    // Not fetched yet, or not available offline: nothing to show, no error
    if (!weather) return null;

    return {
      resolutionM: weather.resolutionM,
      provider: weather.provider,
      samples: weather.samples,
    };
  }

  async getEventNormalization(user: AuthUser, eventId: Event['eventId']) {
    const ability = await this.abilities.getFor({ user });

    const evt = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: eventId }, accessibleBy(ability, 'read').Event],
      },
      include: { activity: true },
    });

    if (!evt) {
      throw new NotFoundException('Event not found');
    }

    const activity = await this.prisma.eventActivity.findUnique({
      where: { eventId: eventId },
      select: { eventActivityId: true, averageNormalizedSpeed: true },
    });

    if (!activity) {
      throw new NotFoundException('Activity not found');
    }

    const normalization =
      await this.prisma.eventActivityNormalization.findUnique({
        where: { eventActivityId: activity.eventActivityId },
        include: { factors: true },
      });

    return {
      averageNormalizedSpeed: activity.averageNormalizedSpeed,
      factors:
        normalization?.factors.map((f) => ({
          factor: f.factor,
          timeSeconds: f.timeSeconds,
          percent: f.percent,
        })) ?? [],
    };
  }

  async setRelatedActivity(
    user: AuthUser,
    eventId: Event['eventId'],
    activityId: Event['eventId'],
  ): Promise<void> {
    const ability = await this.abilities.getFor({ user });

    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: eventId }, accessibleBy(ability, 'update').Event],
      },
    });
    const activity = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: activityId }, accessibleBy(ability, 'read').Event],
      },
    });

    if (!event || !activity) {
      throw new NotFoundException();
    }

    if (
      event.type !== EventType.TRAINING &&
      event.type !== EventType.COMPETITION
    ) {
      throw new BadRequestException(
        'eventId must refer to a training or a competition',
      );
    }

    if (activity.type !== EventType.ACTIVITY) {
      throw new BadRequestException('activityId must refer to an activity');
    }

    const eventActivity = await this.prisma.eventActivity.findUnique({
      where: { eventId: activityId },
    });

    if (!eventActivity) {
      throw new BadRequestException(
        'The activity event does not have a corresponding EventActivity record',
      );
    }

    // A coach reads several athletes: never mix one's activity with another's plan
    if (activity.athleteId !== event.athleteId) {
      throw new BadRequestException(
        'The activity and the session belong to different athletes',
      );
    }

    // An activity is the outcome of a single session: linking it here moves
    // it from the session it was linked to, if any (relatedActivityId is
    // unique, so connecting it twice would fail)
    const { eventActivityId } = eventActivity;
    const elsewhere = {
      where: { relatedActivityId: eventActivityId, NOT: { eventId } },
      data: { relatedActivityId: null },
    };
    const link = {
      where: { eventId },
      data: { relatedActivity: { connect: { eventActivityId } } },
    };
    await this.prisma.$transaction([
      this.prisma.eventTraining.updateMany(elsewhere),
      this.prisma.eventCompetition.updateMany(elsewhere),
      event.type === EventType.COMPETITION
        ? this.prisma.eventCompetition.update(link)
        : this.prisma.eventTraining.update(link),
    ]);
  }

  /**
   * Marks a training done without a recording (gym, forgotten watch): it
   * counts as done, with what the athlete reports and no activity data.
   * Marking it again replaces the report.
   */
  async markSessionDone(
    user: AuthUser,
    eventId: Event['eventId'],
    dto: MarkSessionDoneDto,
  ): Promise<void> {
    await this.findTrainingToUpdate(user, eventId);
    await this.prisma.eventTraining.update({
      where: { eventId },
      data: {
        doneAt: new Date(),
        doneDuration: dto.duration ?? null,
        doneRpe: dto.rpe ?? null,
        doneNote: dto.note || null,
      },
    });
  }

  /** Undoes markSessionDone; a linked activity is left as it is */
  async unmarkSessionDone(
    user: AuthUser,
    eventId: Event['eventId'],
  ): Promise<void> {
    await this.findTrainingToUpdate(user, eventId);
    await this.prisma.eventTraining.update({
      where: { eventId },
      data: {
        doneAt: null,
        doneDuration: null,
        doneRpe: null,
        doneNote: null,
      },
    });
  }

  private async findTrainingToUpdate(user: AuthUser, eventId: number) {
    const ability = await this.abilities.getFor({ user });
    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId }, accessibleBy(ability, 'update').Event],
      },
    });
    if (!event) throw new NotFoundException('Event not found');
    if (event.type !== EventType.TRAINING) {
      throw new BadRequestException('eventId must refer to a training');
    }
    return event;
  }

  async unsetRelatedActivity(
    user: AuthUser,
    eventId: Event['eventId'],
  ): Promise<void> {
    const ability = await this.abilities.getFor({ user });

    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: eventId }, accessibleBy(ability, 'update').Event],
      },
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }

    if (event.type === 'COMPETITION') {
      await this.prisma.eventCompetition.update({
        where: { eventId: eventId },
        data: { relatedActivity: { disconnect: true } },
      });
    } else if (event.type === 'TRAINING') {
      await this.prisma.eventTraining.update({
        where: { eventId: eventId },
        data: { relatedActivity: { disconnect: true } },
      });
    }
  }

  async duplicateEvent(
    user: AuthUser,
    eventId: Event['eventId'],
  ): Promise<Event> {
    const ability = await this.abilities.getFor({ user });

    const event = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: eventId }, accessibleBy(ability, 'read').Event],
      },
      include: EVENT_INCLUDES,
    });

    if (!event) {
      throw new NotFoundException('Event not found');
    }
    await copyableBy(this.prisma, user.userId, [event]);

    const { startDate, endDate, name, type, athleteId } = event;

    const subEntityData: Record<string, unknown> = {
      ...event[type.toLocaleLowerCase() as Lowercase<Event['type']>],
    };

    delete subEntityData.eventTrainingId;
    delete subEntityData.eventCompetitionId;
    delete subEntityData.eventNoteId;
    delete subEntityData.eventActivityId;
    // A copy of a questionnaire is still to answer
    delete subEntityData.answeredAt;
    delete subEntityData.score;
    delete subEntityData.eventId;
    delete subEntityData.relatedActivityId;
    delete subEntityData.relatedActivity;
    // The comment thread stays with the original session (it is unique)
    delete subEntityData.messageThreadId;

    if (type === 'TRAINING') {
      delete subEntityData.workout;
      delete subEntityData.estimatedLoad;
      // A copy is still to do
      delete subEntityData.doneAt;
      delete subEntityData.doneDuration;
      delete subEntityData.doneRpe;
      delete subEntityData.doneNote;
    }

    return this.prisma.event.create({
      data: {
        startDate,
        endDate,
        name,
        type,
        athleteId,
        createdById: user.userId,
        [type.toLocaleLowerCase()]: {
          create: subEntityData,
        },
      },
      include: EVENT_INCLUDES,
    });
  }

  async duplicateEventComplete(
    user: AuthUser,
    eventId: Event['eventId'],
    dto?: { startDate?: Date; endDate?: Date },
  ) {
    const ability = await this.abilities.getFor({ user });

    // Get original event
    const originalEvent = await this.prisma.event.findFirst({
      where: {
        AND: [{ eventId: eventId }, accessibleBy(ability, 'read').Event],
      },
      include: EVENT_INCLUDES,
    });

    if (!originalEvent) {
      throw new NotFoundException('Event not found');
    }

    // The copy stays with the same athlete: resolving repairs zones of
    // another athlete the original may still carry, before anything is written
    const originalWorkout =
      originalEvent.type === 'TRAINING' && originalEvent.training?.workout
        ? await this.prisma.workout.findUnique({
            where: { eventTrainingId: originalEvent.training.eventTrainingId },
            include: {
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
            },
          })
        : null;
    const originalSteps = originalWorkout
      ? mapPrismaWorkoutToDto(originalWorkout).steps
      : null;
    const steps =
      originalSteps && originalEvent.athleteId
        ? await resolveStepsOrRefuse(
            this.prisma,
            originalEvent.athleteId,
            originalEvent.training?.sport,
            originalSteps,
            OWN_SESSION,
          )
        : originalSteps;

    const duplicatedEvent = await this.duplicateEvent(user, eventId);

    if (dto?.startDate || dto?.endDate) {
      const updateData: Prisma.EventUpdateInput = {};
      if (dto.startDate) updateData.startDate = dto.startDate;
      if (dto.endDate) updateData.endDate = dto.endDate;

      await this.prisma.event.update({
        where: { eventId: duplicatedEvent.eventId },
        data: updateData,
      });
    }

    const duplicatedTraining = steps
      ? await this.prisma.eventTraining.findUnique({
          where: { eventId: duplicatedEvent.eventId },
          select: { eventTrainingId: true },
        })
      : null;
    if (steps && duplicatedTraining) {
      await this.prisma.workout.create({
        data: {
          eventTrainingId: duplicatedTraining.eventTrainingId,
          ...mapWorkoutDtoToPrisma({ steps }),
        },
      });
    }

    // Same athlete, same route. Not in duplicateEvent, which also makes the
    // templates a club shares
    const route = await this.prisma.trainingRoute.findFirst({
      where: { training: { eventId } },
    });
    if (route) {
      await this.prisma.trainingRoute.create({
        data: {
          ...routeCopy(route),
          training: { connect: { eventId: duplicatedEvent.eventId } },
        },
      });
    }

    // Get the final duplicated event with updated dates
    const finalDuplicatedEvent = await this.prisma.event.findUnique({
      where: { eventId: duplicatedEvent.eventId },
      include: EVENT_INCLUDES,
    });

    // Compute training load or schedule AI estimation for duplicated training events
    if (
      originalEvent.type === 'TRAINING' &&
      finalDuplicatedEvent?.training &&
      originalEvent.athleteId
    ) {
      const isFuture = finalDuplicatedEvent.startDate > startOfDay(new Date());
      await this.computeAndApplyPlannedTrainingLoad(
        duplicatedEvent.eventId,
        originalEvent.athleteId,
        finalDuplicatedEvent.training.eventTrainingId,
        isFuture,
      );
    }

    // Notify websocket for training load reload (same as updateEvent)
    if (originalEvent.type === 'TRAINING' && originalEvent.athleteId) {
      this.calendarWebSocketService?.notifyWeeklyLoadUpdated(
        originalEvent.athleteId,
        {
          eventId: duplicatedEvent.eventId,
          reason: 'event_updated',
        },
      );
    }

    return this.getEventById(user, duplicatedEvent.eventId);
  }

  // ============================================================================
  // Workout-specific methods (delegated to WorkoutService)
  // ============================================================================

  /**
   * Reorder workout steps for a training event
   */
  async reorderWorkoutSteps(
    user: AuthUser,
    eventId: Event['eventId'],
    data: ReorderWorkoutStepsDto,
  ) {
    return this.workoutService.reorderWorkoutSteps(user, eventId, data);
  }

  /**
   * Duplicate workout from one training to another
   */
  async duplicateWorkout(
    user: AuthUser,
    sourceEventId: Event['eventId'],
    data: DuplicateWorkoutDto,
  ) {
    return this.workoutService.duplicateWorkout(user, sourceEventId, data);
  }

  /**
   * Check if an event is validated based on athlete settings
   */
  private async isEventValidated(
    event: Event & {
      competition: EventCompetition | null;
      training: EventTraining | null;
      note: EventNote | null;
      activity: Omit<
        EventActivity,
        | 'stream'
        | 'recordsVersion'
        | 'gapVersion'
        | 'intensityVersion'
        | 'loadBucketingVersion'
        | 'intensitySeconds'
        | 'efficiencyFactor'
        | 'decouplingPercent'
        | 'flatSpeedPerWatt'
        | 'powerEfficiencyFactor'
        | 'originalStream'
        | 'originalSummary'
      > | null;
    },
  ): Promise<boolean> {
    if (!event.athleteId) return true; // No athlete, consider validated

    // Get athlete settings
    const settings = await this.prisma.athleteSettings.findUnique({
      where: { athleteId: event.athleteId },
    });

    // If no settings, consider validated
    if (!settings || (!settings.requireRpe && !settings.requireComment)) {
      return true;
    }

    // For ACTIVITY events, check RPE and comment
    if (event.type === EVENT_TYPE.ACTIVITY && event.activity) {
      const hasRpe =
        event.activity.rpe !== null && event.activity.rpe !== undefined;
      const hasComment =
        event.activity.description !== null &&
        event.activity.description !== undefined &&
        event.activity.description.trim() !== '';

      if (settings.requireRpe && !hasRpe) return false;
      if (settings.requireComment && !hasComment) return false;

      return true;
    }

    // For TRAINING events, check related activity
    if (
      event.type === EVENT_TYPE.TRAINING &&
      event.training?.relatedActivityId
    ) {
      const relatedActivity = await this.prisma.eventActivity.findUnique({
        where: { eventActivityId: event.training.relatedActivityId },
      });

      if (!relatedActivity) return false;

      const hasRpe =
        relatedActivity.rpe !== null && relatedActivity.rpe !== undefined;
      const hasComment =
        relatedActivity.description !== null &&
        relatedActivity.description !== undefined &&
        relatedActivity.description.trim() !== '';

      if (settings.requireRpe && !hasRpe) return false;
      if (settings.requireComment && !hasComment) return false;

      return true;
    }

    // For COMPETITION events, check related activity
    if (
      event.type === EVENT_TYPE.COMPETITION &&
      event.competition?.relatedActivityId
    ) {
      const relatedActivity = await this.prisma.eventActivity.findUnique({
        where: { eventActivityId: event.competition.relatedActivityId },
      });

      if (!relatedActivity) return false;

      const hasRpe =
        relatedActivity.rpe !== null && relatedActivity.rpe !== undefined;
      const hasComment =
        relatedActivity.description !== null &&
        relatedActivity.description !== undefined &&
        relatedActivity.description.trim() !== '';

      if (settings.requireRpe && !hasRpe) return false;
      if (settings.requireComment && !hasComment) return false;

      return true;
    }

    // For TRAINING and COMPETITION without related activity, they are not validated
    if (
      (event.type === EVENT_TYPE.TRAINING ||
        event.type === EVENT_TYPE.COMPETITION) &&
      !event.training?.relatedActivityId &&
      !event.competition?.relatedActivityId
    ) {
      return false;
    }

    return true;
  }

  /**
   * Get unvalidated sessions for an athlete
   */
  async getUnvalidatedSessions(
    user: AuthUser,
    athleteId: number,
    startDate?: Date,
    endDate?: Date,
  ) {
    const ability = await this.abilities.getFor({ user });

    // Check access to athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }

    // Build date filter if dates are provided
    const dateFilter =
      startDate && endDate
        ? {
            OR: [
              {
                startDate: {
                  gte: startDate,
                  lte: endDate,
                },
              },
              {
                endDate: {
                  gte: startDate,
                  lte: endDate,
                },
              },
              {
                AND: [
                  { startDate: { lte: startDate } },
                  { endDate: { gte: endDate } },
                ],
              },
            ],
          }
        : {};

    // Get all events for the athlete
    const events = await this.prisma.event.findMany({
      where: {
        AND: [
          accessibleBy(ability, 'read').Event,
          {
            athleteId: athleteId,
            type: {
              in: [EVENT_TYPE.ACTIVITY],
            },
          },
          dateFilter,
        ],
      },
      include: EVENT_INCLUDES,
    });

    // Filter unvalidated events
    const unvalidatedEvents = [] as typeof events;
    for (const event of events) {
      const isValidated = await this.isEventValidated(event);
      if (!isValidated) {
        unvalidatedEvents.push(event);
      }
    }

    return unvalidatedEvents.map((e) => this.prismaEventToEvent(e));
  }
}
