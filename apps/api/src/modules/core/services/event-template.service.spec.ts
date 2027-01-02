import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { resolveStepsOrRefuse } from '../helpers/athlete-targets';
import { resolveTargetsForAthlete } from '../helpers/workout-zones';
import { EventTemplateService } from './event-template.service';
import { EventService } from './event.service';

// The FIT SDK, loaded through EventService, is ESM, which Jest cannot load
jest.mock('../helpers/activity-file-parser.service', () => ({
  ActivityFileParserService: class {},
}));
jest.mock('@garmin/fitsdk', () => ({}));

// Resolution has its own tests: keep the steps as they are
jest.mock('../helpers/workout-zones', () => ({
  resolveTargetsForAthlete: jest.fn(
    async (_p: unknown, _a: number, _s: string, steps: unknown) => ({
      steps,
      missing: [],
    }),
  ),
}));
jest.mock('../helpers/athlete-targets', () => ({
  ...jest.requireActual('../helpers/athlete-targets'),
  resolveStepsOrRefuse: jest.fn(
    async (_p: unknown, _a: number, _s: string, steps: unknown) => steps,
  ),
}));
const resolveForSource = jest.mocked(resolveTargetsForAthlete);
const resolveOrRefuse = jest.mocked(resolveStepsOrRefuse);

const zoneTarget = {
  targetType: 'ZONE',
  targetMin: null,
  targetMax: null,
  targetValue: 501,
  metricType: null,
  zoneReference: { type: 'HEARTRATE', name: 'Endurance' },
};

const percentTarget = {
  targetType: 'POWER',
  targetMin: 1.03,
  targetMax: 1.05,
  targetValue: null,
  metricType: 'FTP_RUNNING',
};

/** A workout with a percentage target on a step and on a repeated step */
const workout = {
  workoutId: 1,
  steps: [
    {
      orderIndex: 0,
      stepType: 'WARMUP',
      name: 'Warm up',
      notes: null,
      durationType: 'TIME',
      durationValue: 900,
      durationTarget: null,
      exerciseRef: null,
      tempo: null,
      side: null,
      swimStroke: 'BUTTERFLY',
      swimDrill: 'KICK',
      swimEquipment: 'FINS',
      targets: [percentTarget, zoneTarget],
      repeatBlock: {
        repetitions: 5,
        kind: 'EMOM',
        intervalSeconds: 60,
        timeCapSeconds: null,
        childSteps: [
          {
            orderIndex: 0,
            stepType: 'ACTIVE',
            name: 'Hard',
            notes: null,
            durationType: 'TIME',
            durationValue: 180,
            durationTarget: null,
            exerciseRef: 'c:barbell-full-squat',
            tempo: '3-1-X-0',
            side: 'LEFT',
            swimStroke: 'FREESTYLE',
            swimDrill: 'PULL',
            swimEquipment: 'PULL_BUOY',
            targets: [{ ...percentTarget, metricType: 'HR_MAX' }],
          },
        ],
      },
    },
  ],
};

type SportStepFields = {
  exerciseRef?: string | null;
  tempo?: string | null;
  side?: string | null;
  swimStroke?: string | null;
  swimDrill?: string | null;
  swimEquipment?: string | null;
};

type CreatedWorkout = {
  data: {
    steps: {
      create: Array<
        SportStepFields & {
          targets: {
            create: Array<{
              metricType: string | null;
              zoneReference?: unknown;
            }>;
          };
          repeatBlock?: {
            create: {
              kind?: string;
              intervalSeconds?: number | null;
              timeCapSeconds?: number | null;
              childSteps: {
                create: Array<
                  SportStepFields & {
                    targets: { create: Array<{ metricType: string | null }> };
                  }
                >;
              };
            };
          };
        }
      >;
    };
  };
};

function metricTypes(call: CreatedWorkout) {
  const step = call.data.steps.create[0];
  return {
    step: step.targets.create[0].metricType,
    child:
      step.repeatBlock?.create.childSteps.create[0].targets.create[0]
        .metricType,
  };
}

const user = { userId: 7, athlete: { athleteId: 70 } } as unknown as AuthUser;

/** What strength and swimming steps hold beyond the others */
function sportFields(call: CreatedWorkout) {
  const step = call.data.steps.create[0];
  const repeat = step.repeatBlock?.create;
  const child = repeat?.childSteps.create[0];
  return {
    step: {
      exerciseRef: step.exerciseRef,
      tempo: step.tempo,
      side: step.side,
      swim: [step.swimStroke, step.swimDrill, step.swimEquipment],
    },
    repeat: {
      kind: repeat?.kind,
      intervalSeconds: repeat?.intervalSeconds,
      timeCapSeconds: repeat?.timeCapSeconds,
    },
    child: {
      exerciseRef: child?.exerciseRef,
      tempo: child?.tempo,
      side: child?.side,
      swim: [child?.swimStroke, child?.swimDrill, child?.swimEquipment],
    },
  };
}

const SPORT_FIELDS = {
  step: {
    exerciseRef: null,
    tempo: null,
    side: null,
    swim: ['BUTTERFLY', 'KICK', 'FINS'],
  },
  repeat: { kind: 'EMOM', intervalSeconds: 60, timeCapSeconds: null },
  child: {
    exerciseRef: 'c:barbell-full-squat',
    tempo: '3-1-X-0',
    side: 'LEFT',
    swim: ['FREESTYLE', 'PULL', 'PULL_BUOY'],
  },
};

async function saveTemplate(): Promise<CreatedWorkout> {
  const workoutCreate = jest.fn().mockResolvedValue({ workoutId: 2 });
  const prisma = {
    event: {
      update: jest.fn(),
      findUnique: jest.fn().mockResolvedValue({
        eventId: 11,
        athleteId: 70,
        training: { eventTrainingId: 21, sport: 'RUNNING' },
      }),
    },
    eventTraining: {
      update: jest.fn(),
      findUnique: jest.fn().mockResolvedValue({ eventTrainingId: 20 }),
    },
    workout: {
      findUnique: jest.fn().mockResolvedValue(workout),
      create: workoutCreate,
    },
    eventTemplate: {
      create: jest.fn().mockResolvedValue({ eventTemplateId: 1 }),
    },
  };
  const eventService = {
    duplicateEvent: jest
      .fn()
      .mockResolvedValue({ eventId: 11, type: 'TRAINING' }),
  };
  const service = new EventTemplateService(
    prisma as unknown as PrismaService,
    eventService as unknown as EventService,
    {} as CaslAbilityFactory,
  );

  await service.createEventTemplate(user, { eventId: 10 } as never);

  return workoutCreate.mock.calls[0][0] as CreatedWorkout;
}

async function planFromTemplate(athleteId?: number) {
  const workoutCreate = jest.fn().mockResolvedValue({ workoutId: 3 });
  const prisma: Record<string, unknown> = {
    eventTemplate: {
      findUnique: jest.fn().mockResolvedValue({
        eventTemplateId: 1,
        userId: 7,
        clubId: null,
        event: {
          eventId: 11,
          name: '3min Pendelintervalle',
          type: 'TRAINING',
          training: { eventTrainingId: 21, sport: 'RUNNING', workout },
        },
      }),
    },
    event: {
      create: jest.fn().mockResolvedValue({
        eventId: 12,
        athleteId: 70,
        type: 'TRAINING',
        startDate: new Date('2000-01-01'),
        training: { eventTrainingId: 22, sport: 'RUNNING' },
      }),
    },
    workout: {
      findUnique: jest.fn().mockResolvedValue(workout),
      create: workoutCreate,
    },
  };
  prisma.$transaction = jest.fn((run: (tx: unknown) => unknown) => run(prisma));
  const eventService = {
    emitWorkoutPlannedChanged: jest.fn(),
    computeAndApplyPlannedTrainingLoad: jest.fn(),
    getEventById: jest.fn().mockResolvedValue({ eventId: 12 }),
  };
  const abilities = {
    getFor: jest.fn().mockResolvedValue({ can: () => true }),
  };
  const service = new EventTemplateService(
    prisma as unknown as PrismaService,
    eventService as unknown as EventService,
    abilities as unknown as CaslAbilityFactory,
  );

  const planned = service.useEventTemplate(user, 1, {
    athleteId,
    startDate: new Date('2000-01-01T09:00:00Z'),
    endDate: new Date('2000-01-01T10:00:00Z'),
  });

  return { planned, prisma, workoutCreate };
}

async function plannedWorkout(): Promise<CreatedWorkout> {
  const { planned, workoutCreate } = await planFromTemplate();
  await planned;
  return workoutCreate.mock.calls[0][0] as CreatedWorkout;
}

describe('EventTemplateService', () => {
  it('keeps the reference of percentage targets when saving a template', async () => {
    expect(metricTypes(await saveTemplate())).toEqual({
      step: 'FTP_RUNNING',
      child: 'HR_MAX',
    });
  });

  it('keeps the reference of percentage targets when planning from a template', async () => {
    expect(metricTypes(await plannedWorkout())).toEqual({
      step: 'FTP_RUNNING',
      child: 'HR_MAX',
    });
  });

  it('keeps the exercises and the repeat kind when saving a template', async () => {
    expect(sportFields(await saveTemplate())).toEqual(SPORT_FIELDS);
  });

  it('keeps the exercises and the repeat kind when planning from a template', async () => {
    expect(sportFields(await plannedWorkout())).toEqual(SPORT_FIELDS);
  });

  it('names the zones of the source athlete when saving a template', async () => {
    const created = await saveTemplate();

    expect(resolveForSource).toHaveBeenCalledWith(
      expect.anything(),
      70,
      'RUNNING',
      workout.steps,
    );
    expect(
      created.data.steps.create[0].targets.create[1].zoneReference,
    ).toEqual(zoneTarget.zoneReference);
  });

  it("plans the caller's template on their own calendar as their own session", async () => {
    const created = await plannedWorkout();

    expect(resolveOrRefuse).toHaveBeenCalledWith(
      expect.anything(),
      70,
      'RUNNING',
      workout.steps,
      { kind: 'own' },
    );
    expect(
      created.data.steps.create[0].targets.create[1].zoneReference,
    ).toEqual(zoneTarget.zoneReference);
  });

  it('sends a template to another athlete as a copy, refused if they lack a target', async () => {
    const { planned } = await planFromTemplate(71);
    await planned;

    expect(resolveOrRefuse).toHaveBeenCalledWith(
      expect.anything(),
      71,
      'RUNNING',
      workout.steps,
      { kind: 'copy', athleteId: null },
    );
  });

  it('writes nothing for an athlete who lacks a target', async () => {
    resolveOrRefuse.mockRejectedValueOnce(new Error('missing targets'));
    const { planned, prisma } = await planFromTemplate();

    await expect(planned).rejects.toThrow('missing targets');
    expect(
      (prisma.event as { create: jest.Mock }).create,
    ).not.toHaveBeenCalled();
  });
});
