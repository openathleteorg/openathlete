import { BadRequestException, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { EventService } from './event.service';

// An ESM package Jest cannot load: Node's own require loads it for the export
jest.mock('@garmin/fitsdk', () =>
  process.getBuiltinModule('module').createRequire(__filename)(
    '@garmin/fitsdk',
  ),
);

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// The fixture's training (event 3001) and its run (event 3002)
const TRAINING_EVENT_ID = 3001;
const RUN_EVENT_ID = 3002;

describe('a session marked done without a recording (PostgreSQL)', () => {
  let prisma: PrismaService;
  let events: EventService;
  const athlete = {
    userId: DELETED_USER_ID,
    email: 'athlete@example.com',
    athlete: { athleteId: DELETED_ATHLETE_ID },
    coachAthletes: [],
  } as unknown as AuthUser;
  const stranger = {
    userId: 999_999,
    email: 'stranger@example.com',
    coachAthletes: [],
  } as unknown as AuthUser;
  const done = () =>
    prisma.eventTraining.findUniqueOrThrow({
      where: { eventId: TRAINING_EVENT_ID },
      select: {
        doneAt: true,
        doneDuration: true,
        doneRpe: true,
        doneNote: true,
        relatedActivityId: true,
      },
    });

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    events = new EventService(
      prisma,
      new CaslAbilityFactory(),
      new EventEmitter2(),
      {} as never,
      {} as never,
      {} as never,
      { getParameters: jest.fn().mockResolvedValue(null) } as never,
      {} as never,
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
    await prisma.eventTraining.updateMany({
      data: { relatedActivityId: null },
    });
  });

  it('saves what the athlete reports, and undoes it', async () => {
    await events.markSessionDone(athlete, TRAINING_EVENT_ID, {
      duration: 2700,
      rpe: 0.6,
      note: 'Gym, no watch',
    });
    expect(await done()).toMatchObject({
      doneAt: expect.any(Date),
      doneDuration: 2700,
      doneRpe: 0.6,
      doneNote: 'Gym, no watch',
    });

    // Marking again replaces the report
    await events.markSessionDone(athlete, TRAINING_EVENT_ID, {});
    expect(await done()).toMatchObject({
      doneAt: expect.any(Date),
      doneDuration: null,
      doneRpe: null,
      doneNote: null,
    });

    await events.unmarkSessionDone(athlete, TRAINING_EVENT_ID);
    expect(await done()).toMatchObject({ doneAt: null, doneDuration: null });
  });

  it('keeps an activity linked later, which takes precedence', async () => {
    await events.markSessionDone(athlete, TRAINING_EVENT_ID, {});
    await events.setRelatedActivity(athlete, TRAINING_EVENT_ID, RUN_EVENT_ID);

    const marked = await done();
    expect(marked.relatedActivityId).not.toBeNull();
    expect(marked.doneAt).not.toBeNull();
  });

  it('never copies the mark', async () => {
    await events.markSessionDone(athlete, TRAINING_EVENT_ID, {
      duration: 600,
    });

    const copy = await events.duplicateEvent(athlete, TRAINING_EVENT_ID);

    const training = await prisma.eventTraining.findUniqueOrThrow({
      where: { eventId: copy.eventId },
    });
    expect(training).toMatchObject({ doneAt: null, doneDuration: null });
  });

  it('refuses anything but a training, and other people', async () => {
    await expect(
      events.markSessionDone(athlete, RUN_EVENT_ID, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      events.markSessionDone(stranger, TRAINING_EVENT_ID, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      events.unmarkSessionDone(stranger, TRAINING_EVENT_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
