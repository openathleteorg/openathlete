import { NotFoundException } from '@nestjs/common';

import {
  SPORT_TYPE,
  TRAINING_ZONE_TYPE,
  WORKOUT_STEP_TYPE,
  WORKOUT_TARGET_TYPE,
  createWorkoutBlockSchema,
} from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { WorkoutBlockService } from './workout-block.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('saved workout blocks (PostgreSQL)', () => {
  let prisma: PrismaService;
  let blocks: WorkoutBlockService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    blocks = new WorkoutBlockService(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE "user" RESTART IDENTITY CASCADE');
  });

  const person = async (name: string) =>
    (await prisma.user.create({
      data: {
        email: `${name}@example.com`,
        password: 'hash',
        firstName: name,
        lastName: 'Test',
      },
    })) as unknown as AuthUser;

  const block = createWorkoutBlockSchema.parse({
    name: ' Track ',
    sport: SPORT_TYPE.RUNNING,
    steps: [
      {
        stepType: WORKOUT_STEP_TYPE.REPEAT,
        repeatBlock: {
          repetitions: 6,
          childSteps: [
            {
              stepType: WORKOUT_STEP_TYPE.INTERVAL_ACTIVE,
              notes: 'Stay tall',
              targets: [
                {
                  targetType: WORKOUT_TARGET_TYPE.ZONE,
                  targetValue: 12,
                  zoneReference: {
                    type: TRAINING_ZONE_TYPE.PACE,
                    name: 'Threshold',
                  },
                },
              ],
            },
          ],
        },
      },
    ],
  });

  it('gives the steps back as they were saved, to their author only', async () => {
    const [ana, bob] = [await person('ana'), await person('bob')];
    await blocks.create(ana, block);
    expect(await blocks.list(ana)).toEqual([
      expect.objectContaining({ name: 'Track', steps: block.steps }),
    ]);
    expect(await blocks.list(bob)).toEqual([]);
  });

  it("refuses to change someone else's block", async () => {
    const [ana, bob] = [await person('ana'), await person('bob')];
    const { workoutBlockId } = await blocks.create(ana, block);
    await expect(
      blocks.rename(bob, workoutBlockId, { name: 'Mine' }),
    ).rejects.toThrow(NotFoundException);
    await expect(blocks.remove(bob, workoutBlockId)).rejects.toThrow(
      NotFoundException,
    );
    await blocks.rename(ana, workoutBlockId, { name: 'Oval' });
    expect((await blocks.list(ana))[0].name).toBe('Oval');
    await blocks.remove(ana, workoutBlockId);
    expect(await blocks.list(ana)).toEqual([]);
  });
});
