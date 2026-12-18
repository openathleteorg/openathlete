import { ClubRole } from '@openathlete/database';

import { AccountExportService } from 'src/modules/auth/services/account-export.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { ClubExportService } from './club-export.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

interface ExportedAthlete {
  email: string;
  followed: boolean;
  events: { name: string }[];
}

describe("A club's full export (PostgreSQL)", () => {
  let prisma: PrismaService;
  let exports: ClubExportService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    exports = new ClubExportService(prisma, new AccountExportService(prisma), {
      billingEnabled: false,
    } as never);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('holds the training of the athletes the club follows, and only theirs', async () => {
    await prisma.$executeRawUnsafe(
      'TRUNCATE "user", club RESTART IDENTITY CASCADE',
    );
    const club = await prisma.club.create({ data: { name: 'Lakeside' } });
    const member = (name: string, role: ClubRole) =>
      prisma.user.create({
        data: {
          email: `${name}@example.com`,
          password: 'x',
          firstName: name,
          lastName: 'T',
          athlete: { create: {} },
          clubMemberships: { create: { clubId: club.clubId, role } },
        },
        select: { userId: true, athlete: { select: { athleteId: true } } },
      });
    const coach = await member('coach', ClubRole.OWNER);
    const ana = await member('ana', ClubRole.ATHLETE);
    const ben = await member('ben', ClubRole.ATHLETE);
    for (const athlete of [ana, ben]) {
      await prisma.event.create({
        data: {
          athleteId: athlete.athlete!.athleteId,
          name: 'Tempo run',
          type: 'TRAINING',
          startDate: new Date('2026-12-01T08:00:00Z'),
          endDate: new Date('2026-12-01T09:00:00Z'),
        },
      });
    }
    // The club's coach follows Ana; Ben only trains in its sessions
    await prisma.coachAthlete.create({
      data: {
        userId: coach.userId,
        athleteId: ana.athlete!.athleteId,
        clubId: club.clubId,
      },
    });

    let written = '';
    await exports.export(club.clubId, {
      write: (chunk: string) => (written += chunk),
      end: () => undefined,
    });
    const data = JSON.parse(written) as {
      format: string;
      club: { name: string };
      staff: { email: string; role: string }[];
      athletes: ExportedAthlete[];
    };

    expect(data.format).toBe('openathlete-club-export-v1');
    expect(data.club.name).toBe('Lakeside');
    expect(data.staff).toMatchObject([
      { email: 'coach@example.com', role: 'OWNER' },
    ]);
    expect(
      data.athletes.map(({ email, followed, events }) => ({
        email,
        followed,
        events: events.map((event) => event.name),
      })),
    ).toEqual([
      { email: 'ana@example.com', followed: true, events: ['Tempo run'] },
      { email: 'ben@example.com', followed: false, events: [] },
    ]);
  });
});
