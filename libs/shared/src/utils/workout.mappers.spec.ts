import { describe, expect, it } from 'vitest';

import type { WorkoutDto } from '../types/dtos/core/workout.dto';
import { SPORT_TYPE } from '../types/misc/core/sport-type.enum';
import {
  mapPrismaWorkoutToDto,
  mapWorkoutDtoToPrisma,
  normalizeWorkoutForCreate,
  normalizeWorkoutForExport,
} from './workout.mappers';

// A strength workout as Prisma reads it: a superset of two exercises
const stored = {
  workoutId: 1,
  eventTrainingId: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
  steps: [
    {
      workoutStepId: 10,
      orderIndex: 0,
      stepType: 'REPEAT',
      name: 'Bloc A',
      notes: null,
      durationType: 'OPEN',
      durationValue: null,
      durationTarget: null,
      exerciseRef: null,
      tempo: null,
      side: null,
      workoutId: 1,
      repeatParentId: null,
      targets: [],
      repeatBlock: {
        workoutRepeatId: 5,
        repetitions: 4,
        kind: 'SUPERSET',
        intervalSeconds: null,
        timeCapSeconds: null,
        stepId: 10,
        childSteps: [
          {
            workoutStepId: 11,
            orderIndex: 0,
            stepType: 'INTERVAL_ACTIVE',
            name: 'Squat',
            notes: 'Genoux ouverts',
            durationType: 'REPS',
            durationValue: 8,
            durationTarget: null,
            exerciseRef: 'c:barbell-full-squat',
            tempo: '3-1-1-0',
            side: null,
            targets: [
              {
                workoutStepTargetId: 1,
                targetType: 'WEIGHT',
                targetMin: null,
                targetMax: null,
                targetValue: 80,
                metricType: null,
                stepId: 11,
              },
            ],
          },
          {
            workoutStepId: 12,
            orderIndex: 1,
            stepType: 'INTERVAL_ACTIVE',
            name: 'Fentes',
            notes: null,
            durationType: 'REPS',
            durationValue: 10,
            durationTarget: null,
            exerciseRef: 'u:42',
            tempo: null,
            side: 'EACH',
            targets: [],
          },
        ],
      },
    },
  ],
};

describe('workout mappers', () => {
  it('copies a strength workout whole: exercises, tempo, side and block kind', () => {
    const dto = mapPrismaWorkoutToDto(stored as never);
    const create = mapWorkoutDtoToPrisma({ steps: dto.steps }) as {
      steps: { create: Record<string, unknown>[] };
    };
    const [repeat] = create.steps.create;
    expect(repeat).toMatchObject({
      name: 'Bloc A',
      repeatBlock: {
        create: {
          repetitions: 4,
          kind: 'SUPERSET',
          intervalSeconds: null,
          timeCapSeconds: null,
          childSteps: {
            create: [
              {
                exerciseRef: 'c:barbell-full-squat',
                tempo: '3-1-1-0',
                notes: 'Genoux ouverts',
                durationType: 'REPS',
                durationValue: 8,
                targets: {
                  create: [{ targetType: 'WEIGHT', targetValue: 80 }],
                },
              },
              { exerciseRef: 'u:42', side: 'EACH' },
            ],
          },
        },
      },
    });
  });

  it('keeps the strength fields when the web app sends steps back', () => {
    const dto = mapPrismaWorkoutToDto(stored as never);
    const sent = normalizeWorkoutForCreate({ steps: dto.steps });
    expect(sent.steps[0].repeatBlock).toMatchObject({
      kind: 'SUPERSET',
      childSteps: [
        { exerciseRef: 'c:barbell-full-squat', tempo: '3-1-1-0' },
        { exerciseRef: 'u:42', side: 'EACH' },
      ],
    });
  });

  it('defaults older repeats to plain repetitions', () => {
    const sent = normalizeWorkoutForCreate({
      steps: [
        {
          stepType: 'REPEAT' as never,
          repeatBlock: { repetitions: 3, childSteps: [] },
        },
      ],
    });
    expect(sent.steps[0].repeatBlock?.kind).toBe('REPEAT');
  });

  describe('zone reference', () => {
    const zoneStep = (zoneReference: unknown) => ({
      ...stored,
      steps: [
        {
          ...stored.steps[0],
          stepType: 'STEADY',
          repeatBlock: null,
          targets: [
            {
              workoutStepTargetId: 2,
              targetType: 'ZONE',
              targetMin: null,
              targetMax: null,
              targetValue: 117,
              metricType: null,
              zoneReference,
              stepId: 10,
            },
          ],
        },
      ],
    });
    const reference = { type: 'HEARTRATE', name: 'Endurance' };

    it('carries it from the database to a copy', () => {
      const dto = mapPrismaWorkoutToDto(zoneStep(reference) as never);
      expect(dto.steps[0].targets[0].zoneReference).toEqual(reference);

      const sent = normalizeWorkoutForCreate({ steps: dto.steps });
      const create = mapWorkoutDtoToPrisma(sent) as {
        steps: { create: { targets: { create: unknown[] } }[] };
      };
      expect(create.steps.create[0].targets.create[0]).toMatchObject({
        targetValue: 117,
        zoneReference: reference,
      });
    });

    it('reads a malformed reference as none', () => {
      const dto = mapPrismaWorkoutToDto(
        zoneStep({ type: 'CADENCE', name: 1 }) as never,
      );
      expect(dto.steps[0].targets[0].zoneReference).toBeNull();
    });

    it('leaves it out of the create input when there is none', () => {
      const dto = mapPrismaWorkoutToDto(zoneStep(null) as never);
      const create = mapWorkoutDtoToPrisma({ steps: dto.steps }) as {
        steps: { create: { targets: { create: object[] } }[] };
      };
      expect(create.steps.create[0].targets.create[0]).not.toHaveProperty(
        'zoneReference',
      );
    });
  });
});

describe('normalizeWorkoutForExport', () => {
  it('keeps the zone reference that finds a deleted zone by name', () => {
    const zoneReference = { type: 'HEARTRATE', name: 'Threshold' };
    const workout = {
      steps: [
        {
          orderIndex: 0,
          stepType: 'ACTIVE',
          durationType: 'TIME',
          durationValue: 600,
          targets: [{ targetType: 'ZONE', targetValue: 11, zoneReference }],
        },
      ],
    } as unknown as WorkoutDto;

    const { steps } = normalizeWorkoutForExport({
      sport: SPORT_TYPE.RUNNING,
      workout,
    });

    expect(steps[0].targets[0]).toMatchObject({
      targetValue: 11,
      zoneReference,
    });
  });
});

describe('swimming step fields', () => {
  const swim = {
    swimStroke: 'IM',
    swimDrill: 'PULL',
    swimEquipment: 'PADDLES',
  };
  const swimming = (fields: object) =>
    ({
      ...stored,
      steps: [{ ...stored.steps[0], repeatBlock: null, ...fields }],
    }) as never;

  it('go from the database to a copy', () => {
    const dto = mapPrismaWorkoutToDto(swimming(swim));
    expect(dto.steps[0]).toMatchObject(swim);

    const create = mapWorkoutDtoToPrisma(
      normalizeWorkoutForCreate({ steps: dto.steps }),
    ) as { steps: { create: object[] } };
    expect(create.steps.create[0]).toMatchObject(swim);
  });

  it('change what is sent to a watch only when set', () => {
    const sent = (fields: object) =>
      normalizeWorkoutForExport({
        sport: SPORT_TYPE.SWIMMING,
        workout: mapPrismaWorkoutToDto(swimming(fields)),
      }).steps[0];

    expect(sent(swim)).toMatchObject(swim);
    // Another key would change the hash and send every workout again
    expect(Object.keys(sent({}))).not.toContain('swimStroke');
  });
});
