import { NotFoundException } from '@nestjs/common';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  COACH_USER_ID,
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { cleanUpEndedCoaching } from 'src/modules/club/club-access';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { McpCoachAccessService } from './mcp-coach-access.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const STRANGER_USER_ID = 1003;

describe("Access of coaches' AI assistants (PostgreSQL)", () => {
  let prisma: PrismaService;
  let access: McpCoachAccessService;
  const athlete = {
    userId: DELETED_USER_ID,
    athlete: { athleteId: DELETED_ATHLETE_ID },
  } as AuthUser;
  const where = { athleteId: DELETED_ATHLETE_ID };

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    access = new McpCoachAccessService(prisma);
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
    await prisma.mcpCoachAccess.deleteMany({ where });
  });

  const coach = {
    coachUserId: COACH_USER_ID,
    firstName: 'Co',
    lastName: 'Ach',
  };

  it('lists a coach as refused until the athlete allows them', async () => {
    expect(await access.list(athlete)).toEqual([{ ...coach, grantedAt: null }]);

    const [allowed] = await access.allow(athlete, COACH_USER_ID);
    expect(allowed).toEqual({ ...coach, grantedAt: expect.any(Date) });
    // Again changes nothing, not even the date
    expect(await access.allow(athlete, COACH_USER_ID)).toEqual([allowed]);

    const refused = [{ ...coach, grantedAt: null }];
    expect(await access.withdraw(athlete, COACH_USER_ID)).toEqual(refused);
    expect(await access.withdraw(athlete, COACH_USER_ID)).toEqual(refused);
  });

  it('allows nobody but a coach of the athlete', async () => {
    await expect(access.allow(athlete, STRANGER_USER_ID)).rejects.toThrow(
      NotFoundException,
    );
    expect(await prisma.mcpCoachAccess.count({ where })).toBe(0);
  });

  it("only changes the athlete's own permissions", async () => {
    const other = await prisma.mcpCoachAccess.findMany();
    expect(other).toHaveLength(1);
    await access.withdraw(athlete, other[0].coachUserId);
    expect(await prisma.mcpCoachAccess.findMany()).toEqual(other);
  });

  it('ends with the coaching: a coach who comes back starts refused', async () => {
    await access.allow(athlete, COACH_USER_ID);
    const link = { userId: COACH_USER_ID, athleteId: DELETED_ATHLETE_ID };
    await prisma.$transaction(async (tx) => {
      await tx.coachAthlete.deleteMany({ where: link });
      await cleanUpEndedCoaching(tx, [link]);
    });
    await prisma.coachAthlete.create({ data: link });
    expect(await access.list(athlete)).toEqual([{ ...coach, grantedAt: null }]);
  });
});
