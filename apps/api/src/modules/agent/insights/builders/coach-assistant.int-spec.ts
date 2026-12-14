import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { AiInsight } from '@openathlete/database';
import { AiInsightKind, AiTask, ApiEnvSchemaType } from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  COACH_ATHLETE_ID,
  COACH_USER_ID,
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { CoachNoteService } from 'src/modules/core/services/coach-note.service';
import { CoachService } from 'src/modules/core/services/coach.service';
import { CustomExerciseService } from 'src/modules/core/services/custom-exercise.service';
import { CycleService } from 'src/modules/core/services/cycle.service';
import { EventBatchService } from 'src/modules/core/services/event-batch.service';
import { EventBulkService } from 'src/modules/core/services/event-bulk.service';
import { EventSeriesService } from 'src/modules/core/services/event-series.service';
import { EventService } from 'src/modules/core/services/event.service';
import { MetricService } from 'src/modules/core/services/metric.service';
import { RecordService } from 'src/modules/core/services/record.service';
import { StatisticsService } from 'src/modules/core/services/statistics.service';
import { TrainingLoadService } from 'src/modules/core/services/training-load.service';
import { TrainingZoneService } from 'src/modules/core/services/training-zone.service';
import { McpServerFactory } from 'src/modules/mcp/server/mcp-server.factory';
import { EventCommentService } from 'src/modules/messages/services/event-comment.service';
import { MessageThreadService } from 'src/modules/messages/services/message-thread.service';
import { MessageService } from 'src/modules/messages/services/message.service';
import { CustomMetricService } from 'src/modules/monitoring/services/custom-metric.service';
import { MonitoringEpisodeService } from 'src/modules/monitoring/services/monitoring-episode.service';
import { MonitoringService } from 'src/modules/monitoring/services/monitoring.service';
import { PushNotificationService } from 'src/modules/notification/services/push-notification.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { AiInsightService } from '../ai-insight.service';
import { CoachAssistantBuilder } from './coach-assistant.builder';

// ESM packages Jest cannot load: a Mastra tool is its options here, and the
// FIT import pulled in by the core services is unused
jest.mock('@mastra/core/tools', () => ({
  createTool: (options: unknown) => options,
}));
jest.mock('@mastra/core/agent', () => ({ Agent: jest.fn() }));
jest.mock('@garmin/fitsdk', () => ({}));
// The model calls are faked below
jest.mock('src/modules/ai', () => ({
  AiService: class {},
  AiModelResolverService: class {},
}));

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

/** Coached by nobody in the fixture */
const STRANGER_USER_ID = 1003;
const STRANGER_ATHLETE_ID = 2003;
/** Coached by DELETED_USER_ID too, but not the athlete asked about */
const OTHER_COACHED_ATHLETE_ID = 2009;

type AssistantTool = {
  inputSchema: { shape: Record<string, unknown> };
  execute: (input: Record<string, unknown>) => Promise<string>;
};
type Tools = Record<string, AssistantTool>;

describe('Coach assistant tools (PostgreSQL)', () => {
  let prisma: PrismaService;
  let factory: McpServerFactory;
  /** Coaches COACH_ATHLETE_ID and 2009, and is athlete DELETED_ATHLETE_ID */
  const coach = {
    userId: DELETED_USER_ID,
    email: 'athlete@example.com',
    athlete: { athleteId: DELETED_ATHLETE_ID },
    coachAthletes: [
      { athleteId: COACH_ATHLETE_ID },
      { athleteId: OTHER_COACHED_ATHLETE_ID },
    ],
    clubMemberships: [],
  } as AuthUser;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const abilities = new CaslAbilityFactory();
    const events = new EventService(
      prisma,
      abilities,
      new EventEmitter2(),
      {} as never,
      {} as never,
      { deleteExportsForWorkout: jest.fn() } as never,
      {} as never,
    );
    const bulk = new EventBulkService(prisma, abilities, events);
    const threads = new MessageThreadService(prisma);
    const messages = new MessageService(prisma, threads);
    const load = new TrainingLoadService(prisma, abilities);
    factory = new McpServerFactory(
      prisma,
      abilities,
      events,
      bulk,
      new EventBatchService(prisma, abilities, events, bulk),
      new EventSeriesService(prisma, abilities, events, bulk),
      new CycleService(prisma, abilities),
      new MetricService(prisma, abilities),
      load,
      new TrainingZoneService(prisma, abilities),
      new RecordService(prisma, abilities),
      new StatisticsService(prisma, abilities, load),
      new CustomExerciseService(prisma),
      new CoachService(
        prisma,
        load,
        new MonitoringService(
          prisma,
          new CustomMetricService(prisma, {} as FeatureAccessService),
        ),
        new MonitoringEpisodeService(prisma, {
          sendPushNotification: () => Promise.resolve(true),
        } as unknown as PushNotificationService),
      ),
      new CoachNoteService(prisma),
      new EventCommentService(prisma, abilities, messages),
      threads,
      messages,
      new ConfigService({
        JWT_SECRET_KEY: 'integration-secret-of-at-least-32-chars',
      }) as unknown as ConfigService<ApiEnvSchemaType, true>,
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
    await prisma.$executeRawUnsafe(
      `INSERT INTO "user" (user_id, email, password, first_name, last_name, updated_at) VALUES (${STRANGER_USER_ID}, 'stranger@example.com', 'x', 'Str', 'Anger', now())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO athlete (athlete_id, user_id, updated_at) VALUES (${STRANGER_ATHLETE_ID}, ${STRANGER_USER_ID}, now())`,
    );
    // Everyone allowed AI, so only the links decide
    await prisma.user.updateMany({
      data: { timeZone: 'Europe/Paris', aiDataSharingConsentAt: new Date() },
    });
  });

  /** One planned session per athlete, on the same day */
  async function sessions() {
    const ids: Record<number, number> = {};
    for (const athleteId of [
      COACH_ATHLETE_ID,
      DELETED_ATHLETE_ID,
      OTHER_COACHED_ATHLETE_ID,
      STRANGER_ATHLETE_ID,
    ]) {
      const event = await prisma.event.create({
        data: {
          athleteId,
          name: `Session of ${athleteId}`,
          type: 'TRAINING',
          startDate: new Date('2026-12-10T08:00:00.000Z'),
          endDate: new Date('2026-12-10T09:00:00.000Z'),
          training: { create: { sport: 'RUNNING' } },
        },
      });
      ids[athleteId] = event.eventId;
    }
    return ids;
  }

  const messages = [{ role: 'user' as const, content: 'How was the week?' }];

  /** The builder, with a fake model that runs `script` on the tools */
  function assistant(script: (tools: Tools) => Promise<string>) {
    const ai = {
      generateWithTools: jest.fn(
        (_agent: unknown, _model: unknown, _messages: unknown, tools: Tools) =>
          script(tools),
      ),
    };
    const builder = new CoachAssistantBuilder(
      prisma,
      new CaslAbilityFactory(),
      ai as never,
      factory,
    );
    const ask = (user: AuthUser, athleteId: number) =>
      builder.generate({
        insight: {
          kind: AiInsightKind.COACH_ASSISTANT,
          athleteId,
          input: { messages },
        } as unknown as AiInsight,
        user,
        model: { task: AiTask.COACH_ASSISTANT } as never,
        language: 'English',
      });
    return { builder, ai, ask };
  }

  /** The insights service around the builder, as the app reaches it */
  function insights(script: (tools: Tools) => Promise<string>) {
    const { builder, ai } = assistant(script);
    const resolver = {
      resolveForUser: jest.fn().mockResolvedValue({
        task: AiTask.COACH_ASSISTANT,
      }),
      hasDataSharingConsent: jest.fn(async (userId: number) =>
        Boolean(
          (
            await prisma.user.findUnique({
              where: { userId },
              select: { aiDataSharingConsentAt: true },
            })
          )?.aiDataSharingConsentAt,
        ),
      ),
    };
    const features = {
      can: jest.fn().mockResolvedValue(true),
      canAsCoach: jest.fn().mockResolvedValue(true),
    };
    const queue = { add: jest.fn() };
    const service = new AiInsightService(
      prisma,
      features as never,
      resolver as never,
      queue as never,
      [builder],
    );
    return { service, ai, resolver, queue };
  }

  it("reads the coached athlete's sessions, and no one else's", async () => {
    const ids = await sessions();
    const results: Record<string, string> = {};
    const { ask } = assistant(async (tools) => {
      results.calendar = await tools.get_calendar.execute({
        from: '2026-12-09',
        to: '2026-12-11',
        // A model naming another athlete is ignored: the call is pinned
        athleteId: DELETED_ATHLETE_ID,
      });
      for (const [athleteId, eventId] of Object.entries(ids)) {
        results[athleteId] = await tools.get_session.execute({ eventId });
      }
      return 'done';
    });

    // The refused reads are no sources of the answer
    await expect(ask(coach, COACH_ATHLETE_ID)).resolves.toEqual({
      answer: 'done',
      toolsUsed: ['get_calendar', 'get_session'],
    });
    expect(results.calendar).toContain(`Session of ${COACH_ATHLETE_ID}`);
    expect(results.calendar).not.toContain(`Session of ${DELETED_ATHLETE_ID}`);
    expect(results[COACH_ATHLETE_ID]).toContain(
      `Session of ${COACH_ATHLETE_ID}`,
    );
    // The coach's own sessions, another athlete they coach, a stranger
    for (const athleteId of [
      DELETED_ATHLETE_ID,
      OTHER_COACHED_ATHLETE_ID,
      STRANGER_ATHLETE_ID,
    ]) {
      expect(results[athleteId]).toMatch(/^Error: Event \d+ not found/);
      expect(results[athleteId]).not.toContain('Session of');
    }
  });

  it('offers only read tools, none choosing an athlete', async () => {
    let names: string[] = [];
    const { ask } = assistant(async (tools) => {
      names = Object.keys(tools);
      for (const tool of Object.values(tools)) {
        expect(tool.inputSchema.shape).not.toHaveProperty('athleteId');
      }
      return 'ok';
    });
    await ask(coach, COACH_ATHLETE_ID);
    expect(names).toEqual(
      expect.arrayContaining(['get_athlete_context', 'get_calendar']),
    );
    for (const name of [
      'plan_sessions',
      'save_coach_note',
      'send_message',
      'get_messages',
      'list_athletes',
      'get_athletes_overview',
    ]) {
      expect(names).not.toContain(name);
    }
  });

  it.each([
    ["another coach's athlete", STRANGER_ATHLETE_ID],
    ["the coach's own athlete profile", DELETED_ATHLETE_ID],
  ])('refuses %s before calling the AI', async (_label, athleteId) => {
    const { service, ai, resolver, queue } = insights(async () => 'leak');
    await expect(
      service.request(coach, {
        kind: AiInsightKind.COACH_ASSISTANT,
        athleteId,
        messages,
      }),
    ).rejects.toThrow('Athlete not found');
    expect(resolver.resolveForUser).not.toHaveBeenCalled();
    expect(queue.add).not.toHaveBeenCalled();
    expect(ai.generateWithTools).not.toHaveBeenCalled();
  });

  it('reads nothing once the link to the coach is gone', async () => {
    // The athlete COACH_USER_ID coached until now
    await prisma.coachAthlete.deleteMany({
      where: { userId: COACH_USER_ID, athleteId: DELETED_ATHLETE_ID },
    });
    const { ask, ai } = assistant(async () => 'leak');
    const stale = {
      userId: COACH_USER_ID,
      email: 'coach@example.com',
      athlete: { athleteId: COACH_ATHLETE_ID },
      // What a job started before the unlink would carry
      coachAthletes: [],
      clubMemberships: [],
    } as AuthUser;
    await expect(ask(stale, DELETED_ATHLETE_ID)).rejects.toThrow(
      'Athlete not found',
    );
    expect(ai.generateWithTools).not.toHaveBeenCalled();
  });

  it('refuses an athlete who did not allow AI', async () => {
    await prisma.user.update({
      where: { userId: COACH_USER_ID },
      data: { aiDataSharingConsentAt: null },
    });
    const { service, queue } = insights(async () => 'leak');
    await expect(
      service.request(coach, {
        kind: AiInsightKind.COACH_ASSISTANT,
        athleteId: COACH_ATHLETE_ID,
        messages,
      }),
    ).rejects.toMatchObject({
      response: { code: 'AI_ATHLETE_CONSENT_REQUIRED' },
    });
    expect(queue.add).not.toHaveBeenCalled();
  });

  it("answers in a job, on the coach's AI, and keeps only the answer", async () => {
    const { service, resolver, queue } = insights(async (tools) => {
      await tools.get_athlete_context.execute({});
      return 'A steady week.';
    });
    const pending = await service.request(coach, {
      kind: AiInsightKind.COACH_ASSISTANT,
      athleteId: COACH_ATHLETE_ID,
      messages,
    });
    expect(pending.status).toBe('PENDING');
    await service.run(queue.add.mock.calls[0][1]);

    const saved = await prisma.aiInsight.findUniqueOrThrow({
      where: { aiInsightId: pending.aiInsightId },
    });
    expect(saved).toMatchObject({
      status: 'READY',
      result: { answer: 'A steady week.', toolsUsed: ['get_athlete_context'] },
      // The conversation is erased once answered
      input: null,
    });
    // Never the athlete's allowance, at the request or in the job
    for (const [, , options] of resolver.resolveForUser.mock.calls) {
      expect(options).toEqual({ athleteId: undefined });
    }
  });
});
