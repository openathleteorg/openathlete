import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType } from '@openathlete/shared';

import { CustomMetricService } from 'src/modules/monitoring/services/custom-metric.service';
import { MonitoringEpisodeService } from 'src/modules/monitoring/services/monitoring-episode.service';
import { MonitoringService } from 'src/modules/monitoring/services/monitoring.service';
import { StaffReportService } from 'src/modules/monitoring/services/staff-report.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';
import { TransparencyService } from 'src/modules/subscription/services/transparency.service';

import { PushNotificationService } from '../services';
import {
  EmailTransportService,
  OutgoingEmail,
} from '../services/email-transport.service';
import { WeeklyEmailService } from './weekly-email.service';
import { showsSupporterBar } from './weekly-window';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MONDAY = '2026-11-23';
// Monday 7:05 in Paris (UTC+1)
const NOW = new Date('2026-11-23T06:05:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const at = (local: string) => new Date(`${local}+01:00`);

describe('weekly email (PostgreSQL)', () => {
  let prisma: PrismaService;
  let sent: OutgoingEmail[];
  let failNext: boolean;
  let env: Partial<ApiEnvSchemaType>;
  let service: WeeklyEmailService;
  let readiness: boolean;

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
    sent = [];
    failNext = false;
    // Ids start again at 1 with the tables: emails follow them
    nextId = 1;
    env = {
      EMAIL_SIGNATURE: 'Tristan',
      APP_URL: 'https://app.example',
      API_PUBLIC_URL: 'https://api.example',
      JWT_SECRET_KEY: 'secret',
    };
    const transport = {
      isEnabled: () => true,
      send: async (email: OutgoingEmail) => {
        if (failNext) {
          failNext = false;
          throw new Error('The provider is down');
        }
        sent.push(email);
        return true;
      },
    } as unknown as EmailTransportService;
    const config = {
      get: (key: keyof ApiEnvSchemaType) => env[key],
    } as unknown as ConfigService<ApiEnvSchemaType, true>;
    readiness = true;
    const features = {
      canAsCoach: async () => readiness,
    } as unknown as FeatureAccessService;
    service = new WeeklyEmailService(
      prisma,
      transport,
      config,
      new TransparencyService(prisma, config),
      features,
      new StaffReportService(
        prisma,
        new MonitoringService(
          prisma,
          new CustomMetricService(prisma, features),
        ),
        new MonitoringEpisodeService(prisma, {} as PushNotificationService),
      ),
    );
  });

  let nextId = 1;
  const createUser = (
    overrides: {
      timeZone?: string;
      emailWeekly?: boolean;
      emailNewsConsentAt?: Date;
      language?: 'EN' | 'FR';
    } = {},
  ) => {
    const id = nextId++;
    return prisma.user.create({
      data: {
        email: `runner${id}@example.com`,
        password: 'x',
        firstName: 'Ana',
        lastName: 'Lopez',
        language: overrides.language ?? 'EN',
        timeZone: overrides.timeZone ?? 'Europe/Paris',
        onboardingCompleted: true,
        emailWeekly: overrides.emailWeekly ?? true,
        emailNewsConsentAt: overrides.emailNewsConsentAt ?? null,
        athlete: { create: {} },
      },
      select: { userId: true, athlete: { select: { athleteId: true } } },
    });
  };

  let nextActivity = 1;
  const addActivity = async (
    athleteId: number,
    startDate: Date,
    options: { distance?: number; trimp?: number; provider?: 'GARMIN' } = {},
  ) => {
    const event = await prisma.event.create({
      data: {
        name: `Run ${nextActivity}`,
        type: 'ACTIVITY',
        startDate,
        endDate: new Date(startDate.getTime() + HOUR),
        athleteId,
        activity: {
          create: {
            distance: options.distance ?? 10_000,
            elevationGain: 100,
            movingTime: 3600,
            averageSpeed: 3,
            maxSpeed: 4,
            externalId: `activity-${nextActivity++}`,
            sport: 'RUNNING',
            provider: options.provider ?? 'STRAVA',
          },
        },
      },
      select: { activity: { select: { eventActivityId: true } } },
    });
    const activityId = event.activity!.eventActivityId;
    if (options.trimp) {
      const calculation = await prisma.trainingLoadCalculation.upsert({
        where: { athleteId_type: { athleteId, type: 'TRIMP' } },
        create: { athleteId, type: 'TRIMP' },
        update: {},
      });
      await prisma.trainingLoadEntry.create({
        data: {
          calculationId: calculation.trainingLoadCalculationId,
          activityId,
          value: options.trimp,
          date: new Date(`${startDate.toISOString().slice(0, 10)}T00:00:00Z`),
        },
      });
    }
    return activityId;
  };

  const addSession = (
    athleteId: number,
    startDate: Date,
    name: string,
    relatedActivityId?: number,
  ) =>
    prisma.event.create({
      data: {
        name,
        type: 'TRAINING',
        startDate,
        endDate: new Date(startDate.getTime() + HOUR),
        athleteId,
        training: {
          create: { sport: 'RUNNING', goalDuration: 3600, relatedActivityId },
        },
      },
    });

  const sendDue = async (now = NOW) => {
    const due = await service.dueRecipients(now);
    for (const job of due) await service.sendJob(job, now);
    return due;
  };

  it('recaps a planned week: done against planned, the form, what comes', async () => {
    const { userId, athlete } = await createUser();
    const athleteId = athlete!.athleteId;
    // The week before, for the comparison
    await addActivity(athleteId, at('2026-11-10T08:00:00'), { trimp: 50 });
    const run = await addActivity(athleteId, at('2026-11-17T08:00:00'), {
      trimp: 60,
    });
    // Sunday 23:30 local is Sunday 22:30 UTC: still the past week
    await addActivity(athleteId, at('2026-11-22T23:30:00'), { trimp: 40 });
    await addSession(athleteId, at('2026-11-17T08:00:00'), 'Tempo', run);
    await addSession(athleteId, at('2026-11-19T08:00:00'), 'Intervals');
    await addSession(athleteId, at('2026-11-24T08:00:00'), 'Easy run');
    // Monday 0:30 local is Sunday 23:30 UTC: already the coming week
    await addSession(athleteId, at('2026-11-23T00:30:00'), 'Night shakeout');

    expect(await sendDue()).toEqual([
      { kind: 'athlete', userId, monday: MONDAY },
    ]);
    expect(sent).toHaveLength(1);
    const [email] = sent;
    expect(email.subject).toBe('Your week: 1 of 2 planned sessions');
    expect(email.senderName).toBe('Tristan · OpenAthlete');
    expect(email.text).toContain('Sessions: 1 of 2');
    expect(email.text).toContain('Load: 100 TRIMP. 100% more');
    expect(email.text).toContain('Fitness (CTL)');
    expect(email.text).toContain('Mon 23: Night shakeout · 1h 00m');
    expect(email.text).toContain('Tue 24: Easy run · 1h 00m');
    expect(email.text).toContain(
      'See my week: https://app.example/dashboard/calendar?utm_source=openathlete&utm_medium=email&utm_campaign=weekly_recap',
    );
    expect(email.text).toContain(
      `https://app.example/emails/unsubscribe?token=${userId}.weekly.`,
    );
    expect(email.headers).toEqual({
      'List-Unsubscribe': expect.stringMatching(
        new RegExp(
          `^<https://api\\.example/emails/unsubscribe\\?token=${userId}\\.weekly\\.[\\w-]+>$`,
        ),
      ),
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
    // Strava data only: no Garmin attribution
    expect(email.text).not.toContain('Garmin');

    // Once a week, whatever runs again
    expect(await sendDue(new Date(NOW.getTime() + HOUR))).toEqual([]);
    expect(await service.send({ userId, monday: MONDAY }, NOW)).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('asks an athlete without a plan to plan their week', async () => {
    const { athlete } = await createUser({ language: 'FR' });
    await addActivity(athlete!.athleteId, at('2026-11-18T08:00:00'), {
      distance: 21_100,
      provider: 'GARMIN',
    });

    await sendDue();
    expect(sent).toHaveLength(1);
    expect(sent[0].subject.replace(/[\u202f\u00a0]/g, ' ')).toBe(
      'Ta semaine : 1 séance, 21,1 km, 100 m D+',
    );
    expect(sent[0].text).toContain('Rien de prévu pour l’instant.');
    expect(sent[0].text).toContain('Planifie ta semaine: https://app.example');
    expect(sent[0].text).toContain(
      "Analyses issues en partie de données d'appareils Garmin.",
    );
  });

  describe('while the year review is out', () => {
    // Mondays 7:05 in Paris
    const DEC_21 = new Date('2026-12-21T06:05:00Z');
    const DEC_28 = new Date('2026-12-28T06:05:00Z');
    // The first one half an hour into the year, their time: still 2025 in UTC
    const addYear = async (athleteId: number, count: number) => {
      await addActivity(athleteId, at('2026-01-01T00:30:00'));
      for (let i = 1; i < count; i++) {
        await addActivity(athleteId, at('2026-12-15T08:00:00'));
      }
    };

    it('tells of a review not opened yet, first, with a link that opens it', async () => {
      const { athlete } = await createUser();
      await addYear(athlete!.athleteId, 10);

      await sendDue(DEC_21);
      expect(sent).toHaveLength(1);
      expect(sent[0].subject).toMatch(/^Your 2026 in review and your week: /);
      expect(sent[0].text).toContain('Your 2026 in review is ready');
      // Ten sessions are not a figure to open with
      expect(sent[0].text).toContain('Your year in one minute');
      expect(sent[0].text).toContain(
        'See my year in review: https://app.example/dashboard/calendar?yearReview=1&utm_source=openathlete&utm_medium=email&utm_campaign=weekly_recap',
      );
    });

    it('opens with the count of a full year, and says when the last week comes', async () => {
      const { athlete } = await createUser();
      await addYear(athlete!.athleteId, 50);

      await sendDue(DEC_28);
      expect(sent[0].subject).toMatch(
        /^Your 2026 in review, until 2 January · /,
      );
      expect(sent[0].text).toContain('Your 2026 in review: a few days left');
      expect(sent[0].text).toContain('50 sessions this year.');
    });

    it('says nothing once opened, or of a year too thin for a review', async () => {
      const seen = await createUser();
      await addYear(seen.athlete!.athleteId, 10);
      await prisma.user.update({
        where: { userId: seen.userId },
        data: { yearReviewSeenAt: new Date('2026-12-11T10:00:00Z') },
      });
      // Nine this year: the tenth was on New Year's Eve of the year before,
      // their time
      const thin = await createUser();
      await addYear(thin.athlete!.athleteId, 9);
      await addActivity(thin.athlete!.athleteId, at('2025-12-31T23:30:00'));

      await sendDue(DEC_21);
      expect(sent).toHaveLength(2);
      for (const email of sent) {
        expect(email.subject).toMatch(/^Your week: /);
        expect(email.text).not.toContain('in review');
      }
    });

    it('says nothing outside the season', async () => {
      const { athlete } = await createUser();
      await addYear(athlete!.athleteId, 9);
      await addActivity(athlete!.athleteId, at('2026-11-18T08:00:00'));

      await sendDue();
      expect(sent[0].subject).toMatch(/^Your week: /);
      expect(sent[0].text).not.toContain('in review');
    });
  });

  it('tells the records beaten in the week and the weeks in a row, on the local calendar', async () => {
    const { athlete } = await createUser({ language: 'FR' });
    const athleteId = athlete!.athleteId;
    const record = (eventActivityId: number, date: Date, value: number) =>
      prisma.record.create({
        data: {
          athleteId,
          eventActivityId,
          date,
          type: 'SPEED',
          distance: 10_000,
          value,
        },
      });
    // Three Mondays at 0:30 in Paris, Sunday evening in UTC: each counts
    // for the week the athlete lived it in
    const mondays = ['2026-11-02', '2026-11-09', '2026-11-16'].map((day) =>
      at(`${day}T00:30:00`),
    );
    const [oldest, , latest] = await Promise.all(
      mondays.map((start) => addActivity(athleteId, start)),
    );
    await record(oldest, mondays[0], 2990);
    await record(latest, mondays[2], 2905);
    // A first effort is no record: nothing stood before it
    await prisma.record.create({
      data: {
        athleteId,
        eventActivityId: latest,
        date: mondays[2],
        type: 'SPEED',
        distance: 5000,
        value: 1400,
      },
    });

    await sendDue();

    expect(sent).toHaveLength(1);
    const { eventId } = await prisma.eventActivity.findUniqueOrThrow({
      where: { eventActivityId: latest },
      select: { eventId: true },
    });
    expect(sent[0].subject).toBe('Record battu : 10 km – 48:25');
    expect(sent[0].text).toContain('10 km – 48:25 (avant : 49:50)');
    expect(sent[0].text).toContain(
      `https://app.example/dashboard/activity/${eventId}?`,
    );
    expect(sent[0].text).not.toContain('· 5 km');
    expect(sent[0].text).toContain('3 semaines d’affilée');
    expect(sent[0].text).toContain('https://app.example/dashboard/statistics?');
  });

  it('stops after three weeks without activity or session', async () => {
    const quiet = await createUser();
    await addActivity(quiet.athlete!.athleteId, ago(22 * DAY));
    await addSession(quiet.athlete!.athleteId, ago(23 * DAY), 'Old plan');
    // Nothing done lately, but a session planned this week: still written to
    const planning = await createUser();
    await addActivity(planning.athlete!.athleteId, ago(40 * DAY));
    await addSession(planning.athlete!.athleteId, ago(-2 * DAY), 'Comeback');
    // Never anything at all
    await createUser();

    expect(await sendDue()).toEqual([
      { kind: 'athlete', userId: planning.userId, monday: MONDAY },
    ]);
  });

  it('writes to nobody who turned it off, or before 7:00 their time', async () => {
    const off = await createUser({ emailWeekly: false });
    const newYork = await createUser({ timeZone: 'America/New_York' });
    for (const user of [off, newYork]) {
      await addActivity(user.athlete!.athleteId, ago(2 * DAY));
    }
    expect(await sendDue()).toEqual([]);

    // 7:05 in New York
    const later = new Date('2026-11-23T12:05:00Z');
    expect(await sendDue(later)).toEqual([
      { kind: 'athlete', userId: newYork.userId, monday: MONDAY },
    ]);
    // Turned off once queued: the job sends nothing
    expect(
      await service.send({ userId: off.userId, monday: MONDAY }, later),
    ).toBe(false);
  });

  it('gives the claim back when sending fails, for the retry', async () => {
    const { userId, athlete } = await createUser();
    await addActivity(athlete!.athleteId, ago(2 * DAY));
    failNext = true;
    await expect(service.send({ userId, monday: MONDAY }, NOW)).rejects.toThrow(
      'The provider is down',
    );
    expect(await prisma.lifecycleEmail.count()).toBe(0);
    expect(await service.send({ userId, monday: MONDAY }, NOW)).toBe(true);
    expect(
      await prisma.lifecycleEmail.findMany({
        select: { kind: true, ref: true },
      }),
    ).toEqual([{ kind: 'WEEKLY_RECAP', ref: MONDAY }]);
  });

  it('shows the Supporter bar on their week, to those who asked for news', async () => {
    env.STRIPE_SECRET_KEY = 'sk_test';
    // The running costs (the first funding tier), in euros a month
    Object.assign(env, {
      TRANSPARENCY_TIER_1_EUR: 10,
      TRANSPARENCY_TIER_2_EUR: 100,
      TRANSPARENCY_TIER_3_EUR: 1000,
      TRANSPARENCY_TIER_4_EUR: 2000,
    });
    const users = [];
    for (let i = 0; i < 4; i++) {
      const user = await createUser({ emailNewsConsentAt: ago(30 * DAY) });
      await addActivity(user.athlete!.athleteId, ago(2 * DAY));
      users.push(user);
    }
    const noConsent = await createUser();
    await addActivity(noConsent.athlete!.athleteId, ago(2 * DAY));
    // A Supporter counts, and never sees the bar
    await prisma.subscription.create({
      data: {
        userId: users[0].userId,
        plan: 'SUPPORTER',
        status: 'active',
        billingInterval: 'year',
        amountCents: 5000,
      },
    });

    await sendDue();
    const withBar = sent
      .filter((email) => email.text?.includes('Supporters cover'))
      .map((email) => email.to);
    const expected = users
      .slice(1)
      .filter((user) => showsSupporterBar(MONDAY, user.userId))
      .map((user) => `runner${user.userId}@example.com`);
    expect(expected).toHaveLength(1);
    expect(withBar).toEqual(expected);
    // One Supporter is too few for a count: 50 € a year is 3.47 € a month
    // before VAT, of 10 € of costs
    const text = sent.find((email) => withBar.includes(email.to))?.text;
    expect(text).toContain("Supporters cover 34% of OpenAthlete's costs.");
    expect(text).not.toContain('out of a goal of');
  });

  it('keeps the Supporter bar out while the costs are not configured', async () => {
    env.STRIPE_SECRET_KEY = 'sk_test';
    for (let i = 0; i < 4; i++) {
      const user = await createUser({ emailNewsConsentAt: ago(30 * DAY) });
      await addActivity(user.athlete!.athleteId, ago(2 * DAY));
    }

    await sendDue();
    expect(sent).toHaveLength(4);
    expect(sent.some((email) => email.text?.includes('Supporters'))).toBe(
      false,
    );
  });

  it('sends nothing without a signature', async () => {
    const { athlete } = await createUser();
    await addActivity(athlete!.athleteId, ago(2 * DAY));
    env.EMAIL_SIGNATURE = undefined;
    expect(await sendDue()).toEqual([]);
  });

  describe('to coaches', () => {
    const coachOf = async (...athleteIds: number[]) => {
      const coach = await createUser();
      await prisma.coachAthlete.createMany({
        data: athleteIds.map((athleteId) => ({
          userId: coach.userId,
          athleteId,
        })),
      });
      return coach;
    };

    it('lists the athletes to look at: missed, load up, answers', async () => {
      const busy = await createUser();
      const quiet = await createUser();
      const busyId = busy.athlete!.athleteId;
      // 100 TRIMP a week for four weeks, then 200
      for (const day of [
        '2026-10-20',
        '2026-10-27',
        '2026-11-03',
        '2026-11-10',
      ]) {
        await addActivity(busyId, at(`${day}T08:00:00`), { trimp: 100 });
      }
      await addActivity(busyId, at('2026-11-17T08:00:00'), { trimp: 120 });
      await addActivity(busyId, at('2026-11-20T08:00:00'), {
        trimp: 80,
        provider: 'GARMIN',
      });
      await addSession(busyId, at('2026-11-19T08:00:00'), 'Intervals');
      // The quiet one did what was planned, at the usual load
      const run = await addActivity(
        quiet.athlete!.athleteId,
        at('2026-11-18T08:00:00'),
        { trimp: 60 },
      );
      await addSession(
        quiet.athlete!.athleteId,
        at('2026-11-18T08:00:00'),
        'Easy',
        run,
      );
      const coach = await coachOf(busyId, quiet.athlete!.athleteId);
      const questionnaire = await prisma.questionnaire.create({
        data: { title: 'Weekly check-in', coachUserId: coach.userId },
      });
      await prisma.event.create({
        data: {
          name: 'Weekly check-in',
          type: 'QUESTIONNAIRE',
          startDate: at('2026-11-21T08:00:00'),
          endDate: at('2026-11-21T08:00:00'),
          athleteId: busyId,
          questionnaire: {
            create: {
              questionnaireId: questionnaire.questionnaireId,
              answeredAt: at('2026-11-21T19:00:00'),
            },
          },
        },
      });

      const due = await service.dueCoaches(NOW);
      expect(due).toEqual([
        { kind: 'coach', userId: coach.userId, monday: MONDAY },
      ]);
      expect(await service.sendJob(due[0], NOW)).toBe(true);

      const email = sent.find(
        (e) => e.to === `runner${coach.userId}@example.com`,
      )!;
      expect(email.subject).toBe('Your athletes: 1 to look at this week');
      expect(email.text).toContain(
        'Ana Lopez: 1 missed session · load sharply up: +100% on the average of the 4 weeks before · 1 questionnaire answered.',
      );
      expect(email.text).toContain(
        `Their calendar (https://app.example/dashboard/calendar/${busyId}?utm_source=openathlete&utm_medium=email&utm_campaign=coach_weekly)`,
      );
      expect(email.text).toContain(
        'Insights derived in part from Garmin device-sourced data.',
      );
      expect(email.headers!['List-Unsubscribe']).toContain(
        `token=${coach.userId}.coach_weekly.`,
      );
      // Once a week
      expect(await service.dueCoaches(NOW)).toEqual([]);
    });

    it('writes nothing after a quiet week, nor to coaches without athletes', async () => {
      const athlete = await createUser();
      await addActivity(athlete.athlete!.athleteId, ago(2 * DAY));
      const coach = await coachOf(athlete.athlete!.athleteId);
      await createUser();

      const due = await service.dueCoaches(NOW);
      expect(due).toEqual([
        { kind: 'coach', userId: coach.userId, monday: MONDAY },
      ]);
      expect(await service.sendJob(due[0], NOW)).toBe(false);
      expect(sent.filter((e) => e.subject.startsWith('Your athletes'))).toEqual(
        [],
      );
      expect(
        await prisma.lifecycleEmail.count({ where: { kind: 'COACH_WEEKLY' } }),
      ).toBe(0);
    });

    it('tells what moved in the week, with the readiness tool only', async () => {
      const athlete = await createUser();
      const athleteId = athlete.athlete!.athleteId;
      await addActivity(athleteId, ago(2 * DAY));
      const coach = await coachOf(athleteId);
      await prisma.athleteMetric.createMany({
        data: [
          {
            athleteId,
            type: 'WEIGHT',
            value: 70,
            date: new Date('2026-11-12'),
          },
          {
            athleteId,
            type: 'WEIGHT',
            value: 71.6,
            date: new Date('2026-11-20'),
          },
        ],
      });

      readiness = false;
      const [job] = await service.dueCoaches(NOW);
      expect(await service.sendJob(job, NOW)).toBe(false);

      readiness = true;
      expect(await service.sendJob(job, NOW)).toBe(true);
      const email = sent.find(
        (e) => e.to === `runner${coach.userId}@example.com`,
      )!;
      expect(email.subject).toBe('Your athletes: what moved this week');
      expect(email.text).toContain(
        'Ana Lopez: weight +2.3% over the week (71.6 kg).',
      );
      expect(email.text).toContain(
        '/dashboard/coach/report?week=2026-W47&utm_source=openathlete',
      );
    });

    it('respects the coach setting', async () => {
      const athlete = await createUser();
      const coach = await coachOf(athlete.athlete!.athleteId);
      await prisma.user.update({
        where: { userId: coach.userId },
        data: { emailCoachWeekly: false },
      });
      expect(await service.dueCoaches(NOW)).toEqual([]);
    });
  });
});
