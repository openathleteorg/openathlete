import { BadRequestException } from '@nestjs/common';

import {
  DELETED_ATHLETE_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  ensurePrimaryEquipmentPivot,
  setActivityEquipment,
} from './equipment-assignment';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

describe('equipment assignment helpers (PostgreSQL)', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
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
  });

  const equipment = (name: string, type: 'BIKE' | 'CHAIN' | 'CASSETTE') =>
    prisma.equipment.create({
      data: {
        name,
        type,
        isDefault: false,
        sports: ['CYCLING'],
        athleteId: DELETED_ATHLETE_ID,
      },
    });

  const cyclingActivity = (equipmentId?: number) =>
    prisma.event.create({
      data: {
        name: 'Ride',
        type: 'ACTIVITY',
        startDate: new Date('2026-03-01T07:00:00Z'),
        endDate: new Date('2026-03-01T08:00:00Z'),
        athleteId: DELETED_ATHLETE_ID,
        activity: {
          create: {
            sport: 'CYCLING',
            distance: 40000,
            elevationGain: 500,
            movingTime: 5400,
            averageSpeed: 7.4,
            maxSpeed: 12,
            externalId: `ext-ride-${equipmentId ?? 'none'}`,
            equipmentId,
          },
        },
      },
      include: { activity: true },
    });

  const carried = async (eventActivityId: number) =>
    (
      await prisma.eventActivityEquipment.findMany({
        where: { eventActivityId },
        select: { equipmentId: true },
        orderBy: { equipmentId: 'asc' },
      })
    ).map((r) => r.equipmentId);

  const columnOf = async (eventActivityId: number) =>
    (
      await prisma.eventActivity.findUniqueOrThrow({
        where: { eventActivityId },
      })
    ).equipmentId;

  it('swapping the primary detaches the old one but keeps the other pieces attached (#266 point 1, #336 blocker 2)', async () => {
    const bike = await equipment('Road bike', 'BIKE');
    const chain = await equipment('Chain', 'CHAIN');
    const gravel = await equipment('Gravel bike', 'BIKE');
    const ride = await cyclingActivity(bike.equipmentId);
    const eaId = ride.activity!.eventActivityId;
    await prisma.eventActivityEquipment.createMany({
      data: [
        { eventActivityId: eaId, equipmentId: bike.equipmentId },
        { eventActivityId: eaId, equipmentId: chain.equipmentId },
      ],
    });

    // The web form edits the single slot: swap the primary to the other bike,
    // the road bike was the previous primary
    await ensurePrimaryEquipmentPivot(
      prisma,
      DELETED_ATHLETE_ID,
      eaId,
      gravel.equipmentId,
      bike.equipmentId,
    );

    // The bike (previous primary) is detached; the chain (secondary) survived
    // and the gravel bike is now attached (#336 blocker 2)
    expect(await carried(eaId)).toEqual(
      [chain.equipmentId, gravel.equipmentId].sort((a, b) => a - b),
    );
  });

  it('refuses a part as the main equipment', async () => {
    const bike = await equipment('Road bike', 'BIKE');
    const cassette = await equipment('Cassette', 'CASSETTE');
    const ride = await cyclingActivity(bike.equipmentId);
    const eaId = ride.activity!.eventActivityId;

    await expect(
      ensurePrimaryEquipmentPivot(
        prisma,
        DELETED_ATHLETE_ID,
        eaId,
        cassette.equipmentId,
        bike.equipmentId,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('clearing the primary detaches it but keeps the other pieces', async () => {
    const bike = await equipment('Road bike', 'BIKE');
    const chain = await equipment('Chain', 'CHAIN');
    const ride = await cyclingActivity(bike.equipmentId);
    const eaId = ride.activity!.eventActivityId;
    await prisma.eventActivityEquipment.createMany({
      data: [
        { eventActivityId: eaId, equipmentId: bike.equipmentId },
        { eventActivityId: eaId, equipmentId: chain.equipmentId },
      ],
    });

    await ensurePrimaryEquipmentPivot(
      prisma,
      DELETED_ATHLETE_ID,
      eaId,
      null,
      bike.equipmentId,
    );

    // The bike (previous primary) is detached; the chain (secondary) stays
    expect(await carried(eaId)).toHaveLength(1);
  });

  it('data-migration copies legacy assignments into the pivot idempotently (#336 blocker 3)', async () => {
    const bike = await equipment('Road bike', 'BIKE');
    const ride = await cyclingActivity(bike.equipmentId);
    const eaId = ride.activity!.eventActivityId;
    // Start legacy-only: the bike lives in the legacy column, no pivot row yet
    await prisma.eventActivityEquipment.deleteMany({
      where: { eventActivityId: eaId },
    });

    // The migration's data copy (20261228130100_add_equipment_pivot): legacy
    // equipment_id -> pivot, ON CONFLICT DO NOTHING against the unique index
    const copy = () =>
      prisma.$executeRawUnsafe(
        `INSERT INTO "event_activity_equipment" ("event_activity_id", "equipment_id")
         SELECT "event_activity_id", "equipment_id"
         FROM "event_activity"
         WHERE "equipment_id" IS NOT NULL
         ON CONFLICT DO NOTHING`,
      );
    await copy();
    expect(await carried(eaId)).toEqual([bike.equipmentId]);

    // Re-running the migration must not duplicate the row (idempotent)
    await copy();
    expect(await carried(eaId)).toEqual([bike.equipmentId]);
  });

  it('rejects equipment that does not belong to the athlete', async () => {
    const bike = await equipment('Road bike', 'BIKE');
    const ride = await cyclingActivity(bike.equipmentId);
    const eaId = ride.activity!.eventActivityId;

    await expect(
      ensurePrimaryEquipmentPivot(prisma, 9999, eaId, bike.equipmentId),
    ).rejects.toThrow(BadRequestException);
    expect(await carried(eaId)).toEqual([]);
  });

  it('setActivityEquipment replaces the whole set and syncs the primary', async () => {
    const bike = await equipment('Road bike', 'BIKE');
    const chain = await equipment('Chain', 'CHAIN');
    const cassette = await equipment('Cassette', 'CASSETTE');
    const ride = await cyclingActivity(bike.equipmentId);
    const eaId = ride.activity!.eventActivityId;
    await prisma.eventActivityEquipment.createMany({
      data: [
        { eventActivityId: eaId, equipmentId: bike.equipmentId },
        { eventActivityId: eaId, equipmentId: chain.equipmentId },
      ],
    });

    await setActivityEquipment(prisma, DELETED_ATHLETE_ID, eaId, [
      cassette.equipmentId,
    ]);

    expect(await carried(eaId)).toEqual([cassette.equipmentId]);
    // A part is carried, but is not what the ride was done with
    expect(await columnOf(eaId)).toBeNull();
  });

  it('setActivityEquipment([]) detaches everything', async () => {
    const bike = await equipment('Road bike', 'BIKE');
    const ride = await cyclingActivity(bike.equipmentId);
    const eaId = ride.activity!.eventActivityId;
    await prisma.eventActivityEquipment.create({
      data: { eventActivityId: eaId, equipmentId: bike.equipmentId },
    });

    await setActivityEquipment(prisma, DELETED_ATHLETE_ID, eaId, []);

    expect(await carried(eaId)).toEqual([]);
    expect(await columnOf(eaId)).toBeNull();
  });

  it('deduplicates requested ids (#266 point 9)', async () => {
    const bike = await equipment('Road bike', 'BIKE');
    const ride = await cyclingActivity(bike.equipmentId);
    const eaId = ride.activity!.eventActivityId;

    await setActivityEquipment(prisma, DELETED_ATHLETE_ID, eaId, [
      bike.equipmentId,
      bike.equipmentId,
    ]);

    expect(await carried(eaId)).toEqual([bike.equipmentId]);
  });
});
