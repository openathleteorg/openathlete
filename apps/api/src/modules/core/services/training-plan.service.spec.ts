import {
  CYCLE_PHASE,
  SEOPlanData,
  SPORT_TYPE,
  WORKOUT_DURATION_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
} from '@openathlete/shared';

import { AuthUser } from '../../auth/decorators/user.decorator';
import { PrismaService } from '../../prisma/services/prisma.service';
import { MissingAthleteTargetsException } from '../helpers/athlete-targets';
import { TrainingPlanService } from './training-plan.service';

const ATHLETE = 7;

const powerSession = {
  dayOfWeek: 2,
  name: 'Sweet spot',
  sport: SPORT_TYPE.CYCLING,
  description: '',
  workout: {
    steps: [
      {
        stepType: WORKOUT_STEP_TYPE.STEADY,
        durationType: WORKOUT_DURATION_TYPE.TIME,
        durationValue: 1200,
        targets: [
          {
            targetType: WORKOUT_TARGET_TYPE.POWER,
            targetValue: 0.9,
            metricType: 'FTP_CYCLING',
          },
        ],
      },
    ],
  },
};

const plan = (duration: number): SEOPlanData => ({
  plan: {
    name: 'Base',
    description: '',
    goal: 'Ride',
    sportType: SPORT_TYPE.CYCLING,
    distance: 100000,
    duration,
  },
  cycles: [
    {
      name: 'Base',
      description: '',
      phase: CYCLE_PHASE.BASE,
      weeks: [
        { weekNumber: 1, sessions: [] },
        { weekNumber: 2, sessions: [powerSession] },
      ],
    },
  ],
});

const fakePrisma = () => ({
  trainingZone: { findMany: jest.fn(async () => []) },
  athleteMetric: { findMany: jest.fn(async () => []) },
  athlete: {
    findMany: jest.fn(async () => [
      { athleteId: ATHLETE, user: { firstName: 'Ana', lastName: 'Test' } },
    ]),
  },
  trainingPlan: { create: jest.fn(async () => ({ trainingPlanId: 1 })) },
});

const user = { userId: 3, athlete: { athleteId: ATHLETE } } as AuthUser;

describe('TrainingPlanService.importSeoPlan', () => {
  it('refuses before creating the plan when the athlete lacks a metric', async () => {
    const prisma = fakePrisma();
    const service = new TrainingPlanService(prisma as unknown as PrismaService);

    const imported = service.importSeoPlan(user, plan(2), '2026-12-07');

    await expect(imported).rejects.toBeInstanceOf(
      MissingAthleteTargetsException,
    );
    await expect(imported).rejects.toMatchObject({
      athletes: [
        {
          athleteId: ATHLETE,
          missing: [{ kind: 'metric', metricType: 'FTP_CYCLING' }],
        },
      ],
    });
    expect(prisma.trainingPlan.create).not.toHaveBeenCalled();
  });

  it('checks only the weeks the plan places', async () => {
    const prisma = fakePrisma();
    const service = new TrainingPlanService(prisma as unknown as PrismaService);

    // One week: the second, with the power session, is past the plan's end
    await service.importSeoPlan(user, plan(1), '2026-12-07').catch(() => null);

    expect(prisma.athleteMetric.findMany).not.toHaveBeenCalled();
    expect(prisma.trainingPlan.create).toHaveBeenCalled();
  });
});
