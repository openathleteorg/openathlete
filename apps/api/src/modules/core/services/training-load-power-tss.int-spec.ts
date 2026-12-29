import { CaslAbilityFactory } from 'src/modules/auth';
import {
  DELETED_ATHLETE_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { packStream } from '../helpers/stream-codec';
import { TrainingLoadService } from './training-load.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

// The fixture's run (event_activity 3501, event 3002) carries no watts
// channel, so a POWER_TSS entry left on it is stale and must be deleted.
const STALE_ACTIVITY_ID = 3501;
// A cycling activity we add, carrying a watts stream, so the raw SELECT keeps
// exactly it. No FTP is logged for it, so it is selected then skipped — the
// counts stay deterministic without depending on the scoring internals.
const RIDE_EVENT_ID = 3010;
const RIDE_ACTIVITY_ID = 3510;

describe('recalculating POWER_TSS (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: TrainingLoadService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new TrainingLoadService(prisma, new CaslAbilityFactory());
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
    // A stale POWER_TSS entry on the fixture run (no watts channel).
    await prisma.$executeRawUnsafe(
      `INSERT INTO training_load_calculation (training_load_calculation_id, type, athlete_id, updated_at)
       VALUES (3710, 'POWER_TSS', ${DELETED_ATHLETE_ID}, now())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO training_load_entry (date, value, calculation_id, activity_id, updated_at)
       VALUES ('2026-01-06', 50, 3710, ${STALE_ACTIVITY_ID}, now())`,
    );
    // A cycling activity with a watts stream (mirrors the fixture's column set).
    await prisma.$executeRawUnsafe(
      `INSERT INTO event (event_id, start_date, end_date, name, type, athlete_id, updated_at)
       VALUES (${RIDE_EVENT_ID}, '2026-01-06', '2026-01-06', 'Ride', 'ACTIVITY', ${DELETED_ATHLETE_ID}, now())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO event_activity (event_activity_id, event_id, equipment_id, distance, elevation_gain, external_id, average_speed, max_speed, moving_time, sport, stream)
       VALUES (${RIDE_ACTIVITY_ID}, ${RIDE_EVENT_ID}, 2101, 20000, 100, 'garmin-2', 8, 12, 3600, 'CYCLING',
         '{"watts":[200,210,220],"time":[0,60,120]}'::jsonb)`,
    );
  });

  it('deletes stale entries in SQL and selects only the watts activities', async () => {
    // The raw DELETE drops the stale entry on the run (no watts); the raw
    // SELECT keeps only the ride (watts stream). With no FTP for the ride it
    // is skipped, so: 1 deleted, 1 skipped, nothing processed.
    expect(
      await service.recalculateAthletePowerTss(DELETED_ATHLETE_ID),
    ).toEqual({
      processed: 0,
      errors: 0,
      skipped: 1,
      deleted: 1,
    });

    const remaining = await prisma.trainingLoadEntry.count({
      where: {
        calculation: { athleteId: DELETED_ATHLETE_ID, type: 'POWER_TSS' },
      },
    });
    expect(remaining).toBe(0);
  });

  it('keeps the entries of a ride whose recording left the JSON column', async () => {
    await prisma.storedStream.create({
      data: {
        ...(await packStream({ watts: [200, 210], time: [0, 60] })),
        eventActivityId: RIDE_ACTIVITY_ID,
        data: null,
        objectKey: 'streams/v1/ride',
      },
    });
    await prisma.$executeRawUnsafe(
      `UPDATE event_activity SET stream = NULL WHERE event_activity_id = ${RIDE_ACTIVITY_ID}`,
    );
    // Only the run's stale entry goes; the ride is still one to score
    expect(
      await service.recalculateAthletePowerTss(DELETED_ATHLETE_ID),
    ).toEqual({ processed: 0, errors: 0, skipped: 1, deleted: 1 });
  });
});
