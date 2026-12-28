import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { accountFixtureSql } from 'src/modules/auth/services/account-deletion.fixture';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { CalendarWeatherService } from './calendar-weather.service';
import { weatherCell } from './weather/weather-cell';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const user = { userId: 1001 } as AuthUser;
const DAY_MS = 24 * 3600 * 1000;
const day = (key: string) => new Date(`${key}T00:00:00.000Z`);

// Two addresses in one cell of Dresden
const DRESDEN = { latitude: 51.05089, longitude: 13.73832 };
const DRESDEN_TOO = { latitude: 51.0612, longitude: 13.7455 };
const DRESDEN_CELL = weatherCell(DRESDEN.latitude, DRESDEN.longitude);

describe('CalendarWeatherService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: CalendarWeatherService;
  const fetchDaily = jest.fn();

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

    fetchDaily.mockReset().mockResolvedValue([
      { date: '2026-12-27', tempMaxC: 3, tempMinC: -2, weatherCode: 71 },
      { date: '2026-12-28', tempMaxC: 4, tempMinC: -1, weatherCode: 3 },
    ]);
    service = new CalendarWeatherService(
      prisma,
      { getFor: async () => ({ can: () => true }) } as never,
      { fetchDaily, providerName: 'openmeteo' } as never,
    );
  });

  async function setPlace(
    athleteId: number,
    place: { latitude: number; longitude: number },
    more: { weatherLastSeenAt?: Date; weatherLocationEnabled?: boolean } = {},
  ) {
    const data = {
      weatherLocationName: 'Dresden',
      weatherLocationLatitude: place.latitude,
      weatherLocationLongitude: place.longitude,
      ...more,
    };
    await prisma.athleteSettings.upsert({
      where: { athleteId },
      update: data,
      create: { athleteId, ...data },
    });
  }

  it('serves two athletes of one town from the same rows', async () => {
    await setPlace(2001, DRESDEN);
    await setPlace(2002, DRESDEN_TOO);
    await service.refresh(DRESDEN_CELL);
    // A second run writes over the first
    await service.refresh(DRESDEN_CELL);

    const read = (athleteId: number) =>
      service.getForecast(
        user,
        athleteId,
        day('2026-12-27'),
        day('2027-01-02'),
      );
    const first = await read(2001);
    expect(first.days.map((d) => d.date)).toEqual(['2026-12-27', '2026-12-28']);
    expect((await read(2002)).days).toEqual(first.days);

    await expect(prisma.weatherForecastDay.count()).resolves.toBe(2);
    expect(fetchDaily).toHaveBeenCalledTimes(2);
  });

  it('warms each town once, and only for calendars opened lately', async () => {
    const now = new Date();
    const lately = new Date(now.getTime() - 13 * DAY_MS);
    await setPlace(2001, DRESDEN, { weatherLastSeenAt: lately });
    await setPlace(2002, DRESDEN_TOO, { weatherLastSeenAt: lately });
    await expect(service.cellsToWarm(now)).resolves.toEqual([DRESDEN_CELL]);

    const longAgo = new Date(now.getTime() - 15 * DAY_MS);
    await setPlace(2001, DRESDEN, { weatherLastSeenAt: longAgo });
    await setPlace(2002, DRESDEN_TOO, { weatherLocationEnabled: false });
    await expect(service.cellsToWarm(now)).resolves.toEqual([]);
  });

  it('drops past days but keeps the one still running in the west', async () => {
    for (const date of ['2026-12-25', '2026-12-26', '2026-12-27'])
      await prisma.weatherForecastDay.create({
        data: { cellLatitude: 39.74, cellLongitude: -105, date: day(date) },
      });

    // 21:00 on the 26th in Denver
    const now = new Date('2026-12-27T04:00:00.000Z');
    await expect(service.deletePastDays(now)).resolves.toBe(1);
    const left = await prisma.weatherForecastDay.findMany({
      orderBy: { date: 'asc' },
    });
    expect(left.map((row) => row.date)).toEqual([
      day('2026-12-26'),
      day('2026-12-27'),
    ]);
  });
});
