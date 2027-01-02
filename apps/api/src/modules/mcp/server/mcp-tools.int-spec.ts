import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  ApiEnvSchemaType,
  EXERCISE_SIDE,
  McpScope,
  WORKOUT_DURATION_TYPE,
  WORKOUT_REPEAT_KIND,
  mapWorkoutDtoToPrisma,
  strengthSteps,
} from '@openathlete/shared';

import { startOfZonedDay } from 'src/common/utils/time-zone';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import {
  COACH_ATHLETE_ID,
  COACH_USER_ID,
  DELETED_ATHLETE_ID,
  DELETED_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { toZonedDateKey } from 'src/modules/core/helpers/training-load';
import { CoachNoteService } from 'src/modules/core/services/coach-note.service';
import { CoachService } from 'src/modules/core/services/coach.service';
import { CustomExerciseService } from 'src/modules/core/services/custom-exercise.service';
import { CycleService } from 'src/modules/core/services/cycle.service';
import { EquipmentService } from 'src/modules/core/services/equipment.service';
import { EventBatchService } from 'src/modules/core/services/event-batch.service';
import { EventBulkService } from 'src/modules/core/services/event-bulk.service';
import { EventSeriesService } from 'src/modules/core/services/event-series.service';
import { EventService } from 'src/modules/core/services/event.service';
import { MetricService } from 'src/modules/core/services/metric.service';
import { EquipmentProcessor } from 'src/modules/core/services/pipeline/processors/equipment.processor';
import { RecordService } from 'src/modules/core/services/record.service';
import { StatisticsService } from 'src/modules/core/services/statistics.service';
import { TrainingLoadService } from 'src/modules/core/services/training-load.service';
import { TrainingPlanLibraryService } from 'src/modules/core/services/training-plan-library.service';
import { TrainingZoneService } from 'src/modules/core/services/training-zone.service';
import { EventCommentService } from 'src/modules/messages/services/event-comment.service';
import { MessageThreadService } from 'src/modules/messages/services/message-thread.service';
import { MessageService } from 'src/modules/messages/services/message.service';
import { CustomMetricService } from 'src/modules/monitoring/services/custom-metric.service';
import { MonitoringEpisodeService } from 'src/modules/monitoring/services/monitoring-episode.service';
import { MonitoringService } from 'src/modules/monitoring/services/monitoring.service';
import { PushNotificationService } from 'src/modules/notification/services/push-notification.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import { McpClientCategory } from '../auth/client-category';
import { McpAuthService, McpPrincipal } from '../auth/mcp-auth.service';
import { readFileLink } from './file-link';
import { McpServerFactory } from './mcp-server.factory';
import { WORKOUT_STEPS_INCLUDE } from './presenters';

// An ESM package Jest cannot load, pulled in by the FIT import; unused here
jest.mock('@garmin/fitsdk', () => ({}));

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

/** A user who neither coaches nor is coached by the fixture's users */
const STRANGER_USER_ID = 1003;
const STRANGER_ATHLETE_ID = 2003;

type ToolResult = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};

/** A recorded activity: an ACTIVITY event with its one activity row */
function activityData(name: string, externalId: string) {
  return {
    athleteId: DELETED_ATHLETE_ID,
    name,
    startDate: new Date('2026-12-01T07:00:00.000Z'),
    endDate: new Date('2026-12-01T08:00:00.000Z'),
    type: 'ACTIVITY' as const,
    activity: {
      create: {
        sport: 'CYCLING' as const,
        distance: 30_000,
        elevationGain: 250,
        movingTime: 3600,
        averageSpeed: 8.3,
        maxSpeed: 12.5,
        externalId,
      },
    },
  };
}

describe('MCP tools (PostgreSQL)', () => {
  let prisma: PrismaService;
  let factory: McpServerFactory;
  let events: EventService;
  const addActivityProcessingJob = jest.fn().mockResolvedValue(undefined);
  const athlete = {
    userId: DELETED_USER_ID,
    email: 'athlete@example.com',
    athlete: { athleteId: DELETED_ATHLETE_ID },
    coachAthletes: [{ athleteId: COACH_ATHLETE_ID }],
  } as AuthUser;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    const abilities = new CaslAbilityFactory();
    const threads = new MessageThreadService(prisma);
    const messages = new MessageService(prisma, threads);
    events = new EventService(
      prisma,
      abilities,
      new EventEmitter2(),
      threads,
      messages,
      { deleteExportsForWorkout: jest.fn() } as never,
      { getParameters: jest.fn().mockResolvedValue(null) } as never,
      {} as never,
      undefined,
      undefined,
      { addActivityProcessingJob } as never,
    );
    const bulk = new EventBulkService(prisma, abilities, events);
    factory = new McpServerFactory(
      prisma,
      abilities,
      events,
      bulk,
      new EventBatchService(prisma, abilities, events, bulk),
      new EventSeriesService(prisma, abilities, events, bulk),
      new CycleService(prisma, abilities),
      new MetricService(prisma, abilities),
      new TrainingLoadService(prisma, abilities),
      new TrainingZoneService(prisma, abilities),
      new RecordService(prisma, abilities),
      new StatisticsService(
        prisma,
        abilities,
        new TrainingLoadService(prisma, abilities),
      ),
      new CustomExerciseService(prisma),
      new CoachService(
        prisma,
        new TrainingLoadService(prisma, abilities),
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
      new EquipmentService(prisma),
      new ConfigService({
        JWT_SECRET_KEY: 'in...32ch',
        APP_URL: 'https://oa.example.com',
      }) as unknown as ConfigService<ApiEnvSchemaType, true>,
      new TrainingPlanLibraryService(prisma, abilities, events),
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
    await prisma.user.updateMany({ data: { timeZone: 'Europe/Paris' } });
    await prisma.$executeRawUnsafe(
      `INSERT INTO "user" (user_id, email, password, first_name, last_name, updated_at) VALUES (${STRANGER_USER_ID}, 'stranger@example.com', 'x', 'Str', 'Anger', now())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO athlete (athlete_id, user_id, updated_at) VALUES (${STRANGER_ATHLETE_ID}, ${STRANGER_USER_ID}, now())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO training_zone (training_zone_id, name, description, index, type, color, athlete_id, updated_at) VALUES (2203, 'Theirs', '', 0, 'HEARTRATE', '#000', ${STRANGER_ATHLETE_ID}, now())`,
    );
  });

  /** An MCP client connected to a server built for `user` */
  async function connect(
    user: AuthUser,
    scopes: McpScope[] = ['read', 'write'],
    client: McpClientCategory = 'claude',
  ) {
    return connectAs({
      user,
      withheldAthletes: [],
      scopes,
      grantId: 1,
      client,
    });
  }

  /** The same, for what authenticating a token gives */
  async function connectAs(principal: McpPrincipal) {
    const server = factory.create(principal);
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const mcpClient = new Client({ name: 'test', version: '1.0.0' });
    await mcpClient.connect(clientSide);
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      (await mcpClient.callTool({ name, arguments: args })) as ToolResult;
    return { client: mcpClient, call };
  }

  const data = <T = Record<string, unknown>>(result: ToolResult) => {
    if (result.isError) throw new Error(result.content[0].text);
    return result.structuredContent as T;
  };
  const errorOf = (result: ToolResult) => {
    expect(result.isError).toBe(true);
    return result.content[0].text;
  };

  it('offers write tools only to agents allowed to write', async () => {
    const reader = await connect(athlete, ['read']);
    const names = (await reader.client.listTools()).tools.map(
      (tool) => tool.name,
    );
    expect(names).toContain('get_calendar');
    expect(names).not.toContain('plan_sessions');

    const writer = await connect(athlete);
    const tools = (await writer.client.listTools()).tools;
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'plan_sessions',
        'delete_sessions',
        'delete_activity',
        'create_period',
      ]),
    );
    // Every tool documents its output and how it behaves
    for (const tool of tools) {
      expect(tool.outputSchema).toBeDefined();
      expect(tool.annotations?.readOnlyHint).toBe(
        ![
          'plan_sessions',
          'update_session',
          'move_sessions',
          'copy_sessions',
          'copy_sessions_to_athletes',
          'repeat_session',
          'delete_sessions',
          'link_activity',
          'unlink_activity',
          'delete_activity',
          'update_activity',
          'set_activity_equipment',
          'create_equipment',
          'update_equipment',
          'create_period',
          'update_period',
          'delete_period',
          'log_injury',
          'update_injury',
          'delete_injury',
          'log_metrics',
          'update_training_zone',
          'set_training_zones',
          'apply_zone_model',
          'save_coach_note',
          'send_message',
          'apply_plan',
          'shift_plan',
          'remove_plan',
        ].includes(tool.name),
      );
      // ChatGPT's app review requires every tool to say whether it destroys data
      expect(typeof tool.annotations?.destructiveHint).toBe('boolean');
    }
  });

  it('links to the original file of their own activities only', async () => {
    const { call } = await connect(athlete);
    // The fixture's run, with its file
    const file = data<{ url: string; expiresAt: string }>(
      await call('get_activity_file', { eventId: 3002 }),
    );
    expect(file).toMatchObject({
      format: 'FIT',
      sizeBytes: 100,
      sha256: 'fixture-sha256',
    });
    const [base, token] = file.url.split('/files/');
    expect(base).toBe('https://oa.example.com/api/mcp');
    expect(readFileLink('in...32ch', token)).toEqual({
      eventId: 3002,
      grantId: 1,
    });

    // Entered by hand, or imported before files were kept
    const without = await prisma.event.create({
      data: activityData('No file', 'mcp-int-spec-no-file'),
    });
    expect(
      errorOf(await call('get_activity_file', { eventId: without.eventId })),
    ).toContain('no original file');

    // The athlete they coach: readable, but its route is not for a coach
    const coached = await prisma.event.create({
      data: {
        ...activityData('Coached', 'mcp-int-spec-coached'),
        athleteId: COACH_ATHLETE_ID,
      },
    });
    data(await call('get_activity', { eventId: coached.eventId }));
    expect(
      errorOf(await call('get_activity_file', { eventId: coached.eventId })),
    ).toContain('only to the athlete');

    const chatgpt = await connect(athlete, ['read', 'write'], 'chatgpt');
    const { tools } = await chatgpt.client.listTools();
    expect(tools.map((tool) => tool.name)).not.toContain('get_activity_file');
  });

  it('deletes recorded activities only after a matching confirm token', async () => {
    const { call } = await connect(athlete);
    const event = await prisma.event.create({
      data: activityData('Morning ride', 'mcp-int-spec-activity'),
    });

    // The preview names what would go, and deletes nothing
    const preview = data<{
      status: string;
      activities: {
        name: string;
        sport: string;
        distanceKm: number;
        movingMinutes: number;
      }[];
      alsoDeleted: string[];
      confirmToken: string;
    }>(await call('delete_activity', { eventIds: [event.eventId] }));
    expect(preview.status).toBe('preview');
    expect(preview.activities[0]).toMatchObject({
      name: 'Morning ride',
      sport: 'CYCLING',
      distanceKm: 30,
      movingMinutes: 60,
    });
    expect(preview.alsoDeleted).toContain('its records');
    expect(
      await prisma.event.findUnique({ where: { eventId: event.eventId } }),
    ).not.toBeNull();

    // The token, with the same ids, deletes the activity
    const deleted = data<{
      status: string;
      deleted: number[];
      failed: { eventId: number }[];
    }>(
      await call('delete_activity', {
        eventIds: [event.eventId],
        confirmToken: preview.confirmToken,
      }),
    );
    expect(deleted).toEqual({
      status: 'deleted',
      deleted: [event.eventId],
      failed: [],
    });
    expect(
      await prisma.event.findUnique({ where: { eventId: event.eventId } }),
    ).toBeNull();
  });

  it('refuses a confirm token used with different ids', async () => {
    const { call } = await connect(athlete);
    const first = await prisma.event.create({
      data: activityData('Ride A', 'mcp-int-spec-a'),
    });
    const second = await prisma.event.create({
      data: activityData('Ride B', 'mcp-int-spec-b'),
    });

    const preview = data<{ confirmToken: string }>(
      await call('delete_activity', { eventIds: [first.eventId] }),
    );
    expect(
      errorOf(
        await call('delete_activity', {
          eventIds: [first.eventId, second.eventId],
          confirmToken: preview.confirmToken,
        }),
      ),
    ).toMatch(/Confirmation token/);
    expect(
      await prisma.event.count({
        where: { eventId: { in: [first.eventId, second.eventId] } },
      }),
    ).toBe(2);
  });

  it('confirms a full batch whose token outgrows the old 500-character cap', async () => {
    const { call } = await connect(athlete);
    // 50 seven-digit ids: the sealed token runs past 500 characters, so the
    // input schema must not cap confirmToken below what the tool itself
    // issues, or the confirm step of a full batch could never pass
    const ids = Array.from({ length: 50 }, (_, i) => 9_000_001 + i);
    await prisma.event.createMany({
      data: ids.map((eventId) => ({
        eventId,
        athleteId: DELETED_ATHLETE_ID,
        name: `Bulk ride ${eventId}`,
        startDate: new Date('2026-12-02T07:00:00.000Z'),
        endDate: new Date('2026-12-02T08:00:00.000Z'),
        type: 'ACTIVITY' as const,
      })),
    });

    const preview = data<{ confirmToken: string }>(
      await call('delete_activity', { eventIds: ids }),
    );
    expect(preview.confirmToken.length).toBeGreaterThan(500);

    const deleted = data<{ deleted: number[]; failed: { eventId: number }[] }>(
      await call('delete_activity', {
        eventIds: ids,
        confirmToken: preview.confirmToken,
      }),
    );
    expect(deleted.deleted).toHaveLength(50);
    expect(deleted.failed).toHaveLength(0);
  });

  it('refuses planned sessions and points at delete_sessions', async () => {
    const { call } = await connect(athlete);
    const session = await prisma.event.create({
      data: {
        athleteId: DELETED_ATHLETE_ID,
        name: 'Intervals',
        startDate: new Date('2026-12-03T17:00:00.000Z'),
        endDate: new Date('2026-12-03T18:00:00.000Z'),
        type: 'TRAINING',
      },
    });
    expect(
      errorOf(await call('delete_activity', { eventIds: [session.eventId] })),
    ).toMatch(/delete_sessions/);
    expect(
      errorOf(
        await call('update_activity', {
          eventId: session.eventId,
          name: 'Run',
        }),
      ),
    ).toMatch(/update_session/);
  });

  it('refuses a coach deleting an athlete recorded activity', async () => {
    const coach = {
      userId: COACH_USER_ID,
      email: 'coach@example.com',
      athlete: { athleteId: COACH_ATHLETE_ID },
      coachAthletes: [{ athleteId: DELETED_ATHLETE_ID }],
    } as AuthUser;
    const { call } = await connect(coach);
    const event = await prisma.event.create({
      data: activityData('Coached ride', 'mcp-int-spec-coached'),
    });

    // CASL lets a coach manage an athlete's events; recorded activities are
    // the athlete's history, so the tool refuses the coach explicitly
    expect(
      errorOf(await call('delete_activity', { eventIds: [event.eventId] })),
    ).toMatch(/not one of your own/);
    expect(
      await prisma.event.findUnique({ where: { eventId: event.eventId } }),
    ).not.toBeNull();
  });

  describe('gear', () => {
    const coach = {
      userId: COACH_USER_ID,
      email: 'coach@example.com',
      athlete: { athleteId: COACH_ATHLETE_ID },
      coachAthletes: [{ athleteId: DELETED_ATHLETE_ID }],
    } as AuthUser;

    type Gear = {
      equipmentId: number;
      name: string;
      isDefault: boolean;
      retired: boolean;
      totalKm: number;
      periodKm?: number;
      periodActivities?: number;
    };

    async function bike(
      call: (
        name: string,
        args: Record<string, unknown>,
      ) => Promise<ToolResult>,
      name: string,
      extra: Record<string, unknown> = {},
    ) {
      return data<{ equipment: Gear }>(
        await call('create_equipment', {
          name,
          type: 'BIKE',
          sports: ['CYCLING'],
          ...extra,
        }),
      ).equipment;
    }

    async function ride(
      externalId: string,
      start: string,
      equipmentId?: number,
      athleteId = DELETED_ATHLETE_ID,
    ) {
      const base = activityData(externalId, externalId);
      return prisma.event.create({
        data: {
          ...base,
          athleteId,
          startDate: new Date(start),
          endDate: new Date(new Date(start).getTime() + 3600_000),
          activity: {
            create: {
              ...base.activity.create,
              equipmentId,
              // The pivot (event_activity_equipment) is the source of truth
              // for equipment usage (#336 blocker 1), but this direct Prisma
              // seed bypasses the service that keeps the legacy column and the
              // pivot in sync. Seed the pivot row next to the column so
              // pivot-based readers (list_equipment) still count the ride.
              ...(equipmentId != null
                ? { equipmentAssignments: { create: { equipmentId } } }
                : {}),
            },
          },
        },
      });
    }

    const gearOf = async (eventId: number) =>
      (await prisma.eventActivity.findFirst({ where: { eventId } }))
        ?.equipmentId;

    it('edits a recorded activity and reprocesses a changed sport', async () => {
      const { call } = await connect(athlete);
      const { equipmentId } = await bike(call, 'Gravel bike');
      const { eventId } = await ride('change-sport', '2026-10-12T10:00:00Z');
      const changes = {
        name: 'Forest tracks',
        sport: 'GRAVEL_RIDE',
        rpe: 8,
        description: 'Loose gravel',
        equipmentId,
      };
      const result = data(
        await call('update_activity', { eventId, ...changes }),
      );
      expect(result.activity).toMatchObject({ eventId, ...changes });
      const stored = await prisma.eventActivity.findFirstOrThrow({
        where: { eventId },
      });
      expect(stored.rpe).toBeCloseTo(0.8);
      expect(addActivityProcessingJob).toHaveBeenCalledWith(
        stored.eventActivityId,
        eventId,
        true,
      );
      const detached = data(
        await call('update_activity', { eventId, equipmentId: null }),
      );
      expect(detached.activity).toMatchObject({
        name: changes.name,
        rpe: 8,
        description: changes.description,
      });
      expect(await gearOf(eventId)).toBeNull();
    });

    it('rejects invalid effort, foreign activities and foreign gear', async () => {
      const { call } = await connect(athlete);
      const coachBike = await prisma.equipment.create({
        data: {
          name: 'Coach bike',
          type: 'BIKE',
          sports: ['CYCLING'],
          athleteId: COACH_ATHLETE_ID,
        },
      });
      const { eventId } = await ride('own', '2026-10-12T10:00:00Z');
      const foreign = await ride(
        'foreign',
        '2026-10-12T10:00:00Z',
        undefined,
        STRANGER_ATHLETE_ID,
      );
      errorOf(await call('update_activity', { eventId, rpe: 11 }));
      errorOf(
        await call('update_activity', {
          eventId,
          equipmentId: coachBike.equipmentId,
          name: 'Wrong bike',
        }),
      );
      errorOf(
        await call('update_activity', {
          eventId: foreign.eventId,
          name: 'Forbidden',
        }),
      );
      expect(await gearOf(eventId)).toBeNull();
      expect(
        data(await call('update_activity', { eventId, rpe: 7 })).activity,
      ).toMatchObject({ name: 'own', rpe: 7 });
    });

    it("refuses a coach editing an athlete's recorded activity or its gear", async () => {
      const { call } = await connect(coach);
      const coachBike = await bike(call, 'Coach bike');
      const { eventId } = await ride('coached', '2026-10-12T10:00:00Z');

      // CASL lets a coach manage an athlete's events; recorded activities are
      // the athlete's history, so the tools refuse the coach explicitly
      expect(
        errorOf(
          await call('update_activity', {
            eventId,
            rpe: 7,
            description: 'Edited by the coach',
          }),
        ),
      ).toMatch(/not one of your own/);
      const result = data<{ updated: number[]; failed: { eventId: number }[] }>(
        await call('set_activity_equipment', {
          equipmentId: coachBike.equipmentId,
          eventIds: [eventId],
        }),
      );
      expect(result).toMatchObject({ updated: [], failed: [{ eventId }] });
      const stored = await prisma.eventActivity.findFirstOrThrow({
        where: { eventId },
      });
      expect(stored).toMatchObject({
        rpe: null,
        description: '',
        equipmentId: null,
      });
    });

    it('gives the km of each bike over a period and in total', async () => {
      const { call } = await connect(athlete);
      const road = await bike(call, 'Road bike');
      const gravel = await bike(call, 'Gravel bike');
      await ride('last-year', '2025-12-31T10:00:00.000Z', road.equipmentId);
      await ride('this-year-1', '2026-03-01T10:00:00.000Z', road.equipmentId);
      await ride('this-year-2', '2026-06-01T10:00:00.000Z', road.equipmentId);
      await ride('this-year-3', '2026-07-01T10:00:00.000Z', gravel.equipmentId);
      // 23:30 UTC on Dec 31 is already Jan 1 in Paris: this year
      await ride(
        'paris-new-year',
        '2025-12-31T23:30:00.000Z',
        gravel.equipmentId,
      );

      const listed = data<{ from: string; to: string; equipment: Gear[] }>(
        await call('list_equipment', { from: '2026-01-01', to: '2026-12-31' }),
      );
      expect(listed).toMatchObject({ from: '2026-01-01', to: '2026-12-31' });
      const byName = Object.fromEntries(
        listed.equipment.map((item) => [item.name, item]),
      );
      expect(byName['Road bike']).toMatchObject({
        totalKm: 90,
        periodKm: 60,
        periodActivities: 2,
      });
      expect(byName['Gravel bike']).toMatchObject({
        totalKm: 60,
        periodKm: 60,
        periodActivities: 2,
      });

      const total = data<{ equipment: Gear[] }>(await call('list_equipment'));
      expect(total.equipment[0].periodKm).toBeUndefined();
    });

    it('keeps one default per sport', async () => {
      const { call } = await connect(athlete);
      const road = await bike(call, 'Road bike', { isDefault: true });
      const gravel = await bike(call, 'Gravel bike', { isDefault: true });
      const isDefault = async (equipmentId: number) =>
        (await prisma.equipment.findUnique({ where: { equipmentId } }))
          ?.isDefault;
      expect(await isDefault(road.equipmentId)).toBe(false);
      expect(await isDefault(gravel.equipmentId)).toBe(true);

      const updated = data<{ equipment: Gear }>(
        await call('update_equipment', {
          equipmentId: road.equipmentId,
          isDefault: true,
        }),
      ).equipment;
      expect(updated.isDefault).toBe(true);
      expect(await isDefault(gravel.equipmentId)).toBe(false);

      const other = await bike(call, 'Other', {
        sports: ['GRAVEL_RIDE'],
        isDefault: true,
      });
      data(
        await call('update_equipment', {
          equipmentId: road.equipmentId,
          sports: ['GRAVEL_RIDE'],
        }),
      );
      expect(await isDefault(other.equipmentId)).toBe(false);
    });

    it('never attaches retired gear to a new activity', async () => {
      const { call } = await connect(athlete);
      const old = await bike(call, 'Old bike', { isDefault: true });
      const retired = data<{ equipment: Gear }>(
        await call('update_equipment', {
          equipmentId: old.equipmentId,
          retired: true,
        }),
      ).equipment;
      expect(retired).toMatchObject({ retired: true, isDefault: false });

      const event = await ride('after-retirement', '2026-12-05T10:00:00.000Z');
      const activity = await prisma.eventActivity.findFirstOrThrow({
        where: { eventId: event.eventId },
      });
      await new EquipmentProcessor(prisma).run({
        eventActivityId: activity.eventActivityId,
        eventId: event.eventId,
      });
      expect(await gearOf(event.eventId)).toBeNull();
      expect(
        errorOf(
          await call('update_equipment', {
            equipmentId: old.equipmentId,
            retired: true,
            isDefault: true,
          }),
        ),
      ).toMatch(/cannot be the default/);
    });

    it('sets the gear of many activities, reporting the ones it cannot reach', async () => {
      const { call } = await connect(athlete);
      const gravel = await bike(call, 'Gravel bike');
      const first = await ride('ride-1', '2026-12-01T10:00:00.000Z');
      const second = await ride('ride-2', '2026-12-02T10:00:00.000Z');
      const foreign = await ride(
        'stranger-ride',
        '2026-12-02T10:00:00.000Z',
        undefined,
        STRANGER_ATHLETE_ID,
      );

      const result = data<{
        updated: number[];
        failed: { eventId: number; reason: string }[];
      }>(
        await call('set_activity_equipment', {
          equipmentId: gravel.equipmentId,
          eventIds: [first.eventId, foreign.eventId, second.eventId],
        }),
      );
      expect(result.updated).toEqual([first.eventId, second.eventId]);
      expect(result.failed).toEqual([
        { eventId: foreign.eventId, reason: expect.any(String) },
      ]);
      expect(await gearOf(first.eventId)).toBe(gravel.equipmentId);
      expect(await gearOf(foreign.eventId)).toBeNull();

      data(
        await call('set_activity_equipment', {
          equipmentId: null,
          eventIds: [first.eventId],
        }),
      );
      expect(await gearOf(first.eventId)).toBeNull();
    });

    it("keeps a coach to their own gear, never a coached athlete's", async () => {
      await prisma.equipment.create({
        data: {
          name: 'Athlete shoes',
          type: 'SHOE',
          sports: ['RUNNING'],
          athleteId: DELETED_ATHLETE_ID,
        },
      });
      const { call } = await connect(coach);
      const created = data<{ athleteId: number; equipment: Gear }>(
        await call('create_equipment', {
          name: 'Race shoes',
          type: 'SHOE',
          sports: ['RUNNING'],
        }),
      );
      expect(created.athleteId).toBe(COACH_ATHLETE_ID);
      const listed = data<{ athleteId: number; equipment: Gear[] }>(
        await call('list_equipment'),
      );
      expect(listed.athleteId).toBe(COACH_ATHLETE_ID);
      expect(listed.equipment.map((item) => item.name)).toEqual(['Race shoes']);
    });

    it("refuses a stranger's gear", async () => {
      const stranger = await prisma.equipment.create({
        data: {
          name: 'Their bike',
          type: 'BIKE',
          sports: ['CYCLING'],
          athleteId: STRANGER_ATHLETE_ID,
        },
      });
      const { call } = await connect(athlete);
      expect(
        data<{ equipment: Gear[] }>(await call('list_equipment')).equipment,
      ).not.toContainEqual(expect.objectContaining({ name: 'Their bike' }));
      expect(
        errorOf(
          await call('update_equipment', {
            equipmentId: stranger.equipmentId,
            name: 'Mine now',
          }),
        ),
      ).toMatch(/not found/);
      const event = await ride('own-ride', '2026-12-01T10:00:00.000Z');
      expect(
        errorOf(
          await call('set_activity_equipment', {
            equipmentId: stranger.equipmentId,
            eventIds: [event.eventId],
          }),
        ),
      ).toMatch(/not found/);
      expect(
        (
          await prisma.equipment.findUniqueOrThrow({
            where: { equipmentId: stranger.equipmentId },
          })
        ).name,
      ).toBe('Their bike');
    });
  });

  it('keeps activity edits and gear away from the health-free client', async () => {
    const { client } = await connect(athlete, ['read', 'write'], 'chatgpt');
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    for (const name of [
      'delete_activity',
      'update_activity',
      'set_activity_equipment',
      'list_equipment',
      'create_equipment',
      'update_equipment',
    ]) {
      expect(names).not.toContain(name);
    }
    expect(names).toContain('delete_sessions');
  });

  it('keeps the health-free client on the single-zone tool', async () => {
    const names = async (client: McpClientCategory) =>
      (
        await (
          await connect(athlete, ['read', 'write'], client)
        ).client.listTools()
      ).tools.map((tool) => tool.name);
    const chatgpt = await names('chatgpt');
    expect(chatgpt).toContain('update_training_zone');
    expect(chatgpt).not.toContain('set_training_zones');
    expect(chatgpt).not.toContain('apply_zone_model');
    const claude = await names('claude');
    expect(claude).not.toContain('update_training_zone');
    expect(claude).toEqual(
      expect.arrayContaining(['set_training_zones', 'apply_zone_model']),
    );

    const { call } = await connect(athlete, ['read', 'write'], 'chatgpt');
    expect(
      data(
        await call('update_training_zone', {
          zoneId: 2201,
          min: 105,
          max: 135,
        }),
      ),
    ).toEqual({
      zoneId: 2201,
      type: 'HEARTRATE',
      name: 'Z1',
      min: 105,
      max: 135,
    });
    expect(
      errorOf(
        await call('update_training_zone', { zoneId: 2203, min: 1, max: 2 }),
      ),
    ).toContain('not found');
  });

  /**
   * A planned strength session on the ride's day, by default of the athlete
   * this suite connects as. DELETED_ATHLETE_ID is the shared integration
   * fixture, named after the account deletion test it was written for:
   * nothing is deleted here
   */
  const strengthSession = (name: string, athleteId = DELETED_ATHLETE_ID) =>
    prisma.event.create({
      data: {
        athleteId,
        name,
        startDate: new Date('2026-12-01T06:00:00.000Z'),
        endDate: new Date('2026-12-01T07:00:00.000Z'),
        type: 'TRAINING',
        training: { create: { sport: 'STRENGTH', goalDuration: 3600 } },
      },
    });
  const linkedActivityOf = async (sessionId: number) =>
    (
      await prisma.eventTraining.findUnique({
        where: { eventId: sessionId },
        select: { relatedActivity: { select: { eventId: true } } },
      })
    )?.relatedActivity?.eventId ?? null;

  it('links an activity of another sport to a session, moves it and unlinks it', async () => {
    const { call } = await connect(athlete);
    const strength = await strengthSession('Strength');
    // The automatic match wants the same sport: a cycling activity stays
    // apart from a strength session
    const ride = await prisma.event.create({
      data: activityData('Cross-training', 'mcp-int-spec-link'),
    });

    const linked = data<{ items: Record<string, unknown>[] }>(
      await call('link_activity', {
        sessionId: strength.eventId,
        activityId: ride.eventId,
      }),
    );
    expect(linked.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventId: strength.eventId,
          status: 'done',
          doneActivityId: ride.eventId,
        }),
        expect.objectContaining({
          eventId: ride.eventId,
          plannedSessionId: strength.eventId,
        }),
      ]),
    );

    // An activity belongs to one session: linking it elsewhere moves it
    const other = await strengthSession('Core');
    expect(
      data(
        await call('link_activity', {
          sessionId: other.eventId,
          activityId: ride.eventId,
        }),
      ),
    ).toMatchObject({ movedFromSessionId: strength.eventId });
    expect(await linkedActivityOf(strength.eventId)).toBeNull();
    expect(await linkedActivityOf(other.eventId)).toBe(ride.eventId);

    expect(
      data(await call('unlink_activity', { sessionId: other.eventId })),
    ).toMatchObject({ unlinkedActivityId: ride.eventId });
    expect(await linkedActivityOf(other.eventId)).toBeNull();
    expect(
      await prisma.event.findUnique({ where: { eventId: ride.eventId } }),
    ).not.toBeNull();
  });

  it("refuses to link another athlete's activity, or a note", async () => {
    const { call } = await connect(athlete);
    const strength = await strengthSession('Strength');
    const theirs = await prisma.event.create({
      data: {
        ...activityData('Their ride', 'mcp-int-spec-link-stranger'),
        athleteId: STRANGER_ATHLETE_ID,
      },
    });
    expect(
      errorOf(
        await call('link_activity', {
          sessionId: strength.eventId,
          activityId: theirs.eventId,
        }),
      ),
    ).toMatch(/not found/);
    // Nor to a session of an athlete they do not reach
    const theirSession = await strengthSession('Theirs', STRANGER_ATHLETE_ID);
    expect(
      errorOf(
        await call('link_activity', {
          sessionId: theirSession.eventId,
          activityId: theirs.eventId,
        }),
      ),
    ).toMatch(/not found/);
    expect(await linkedActivityOf(theirSession.eventId)).toBeNull();

    const note = await prisma.event.create({
      data: {
        athleteId: DELETED_ATHLETE_ID,
        name: 'Note',
        startDate: new Date('2026-12-01T06:00:00.000Z'),
        endDate: new Date('2026-12-01T07:00:00.000Z'),
        type: 'NOTE',
        note: { create: { description: 'Rest' } },
      },
    });
    const ride = await prisma.event.create({
      data: activityData('Ride', 'mcp-int-spec-link-note'),
    });
    expect(
      errorOf(
        await call('link_activity', {
          sessionId: note.eventId,
          activityId: ride.eventId,
        }),
      ),
    ).toMatch(/not a planned session or race/);
  });

  it("lets a coach link their athlete's activity, as in the calendar", async () => {
    const coach = {
      userId: COACH_USER_ID,
      email: 'coach@example.com',
      athlete: { athleteId: COACH_ATHLETE_ID },
      coachAthletes: [{ athleteId: DELETED_ATHLETE_ID }],
    } as AuthUser;
    const { call } = await connect(coach);
    const strength = await strengthSession('Strength');
    const ride = await prisma.event.create({
      data: activityData('Coached cross-training', 'mcp-int-spec-link-coach'),
    });

    data(
      await call('link_activity', {
        sessionId: strength.eventId,
        activityId: ride.eventId,
      }),
    );
    expect(await linkedActivityOf(strength.eventId)).toBe(ride.eventId);
  });

  it("replaces a session's activity, and unlinks twice without harm", async () => {
    const { call } = await connect(athlete);
    const strength = await strengthSession('Strength');
    const first = await prisma.event.create({
      data: activityData('First', 'mcp-int-spec-link-first'),
    });
    const second = await prisma.event.create({
      data: activityData('Second', 'mcp-int-spec-link-second'),
    });
    data(
      await call('link_activity', {
        sessionId: strength.eventId,
        activityId: first.eventId,
      }),
    );

    // A session holds one activity: the one linked before is let go
    const replaced = data<{
      items: Record<string, unknown>[];
      unlinkedActivityId?: number;
    }>(
      await call('link_activity', {
        sessionId: strength.eventId,
        activityId: second.eventId,
      }),
    );
    expect(replaced.unlinkedActivityId).toBe(first.eventId);
    const dropped = replaced.items.find(
      (item) => item.eventId === first.eventId,
    );
    expect(dropped).toBeDefined();
    expect(dropped?.plannedSessionId).toBeUndefined();
    expect(await linkedActivityOf(strength.eventId)).toBe(second.eventId);

    // Linking the same pair again changes nothing and reports no move
    const again = data(
      await call('link_activity', {
        sessionId: strength.eventId,
        activityId: second.eventId,
      }),
    );
    expect(again.movedFromSessionId).toBeUndefined();
    expect(again.unlinkedActivityId).toBeUndefined();

    expect(
      data(await call('unlink_activity', { sessionId: strength.eventId })),
    ).toMatchObject({ unlinkedActivityId: second.eventId });
    const twice = data<{
      items: Record<string, unknown>[];
      unlinkedActivityId?: number;
    }>(await call('unlink_activity', { sessionId: strength.eventId }));
    expect(twice.unlinkedActivityId).toBeUndefined();
    expect(twice.items).toEqual([
      expect.objectContaining({ eventId: strength.eventId }),
    ]);
    expect(await linkedActivityOf(strength.eventId)).toBeNull();
  });

  it('links the activity of a race', async () => {
    const { call } = await connect(athlete);
    const race = await prisma.event.create({
      data: {
        athleteId: DELETED_ATHLETE_ID,
        name: 'Gran fondo',
        startDate: new Date('2026-12-01T06:00:00.000Z'),
        endDate: new Date('2026-12-01T12:00:00.000Z'),
        type: 'COMPETITION',
        competition: { create: { sport: 'CYCLING' } },
      },
    });
    const ride = await prisma.event.create({
      data: activityData('Race ride', 'mcp-int-spec-link-race'),
    });

    data(
      await call('link_activity', {
        sessionId: race.eventId,
        activityId: ride.eventId,
      }),
    );
    const linkedRace = await prisma.eventCompetition.findUnique({
      where: { eventId: race.eventId },
      select: { relatedActivity: { select: { eventId: true } } },
    });
    expect(linkedRace?.relatedActivity?.eventId).toBe(ride.eventId);

    expect(
      data(await call('unlink_activity', { sessionId: race.eventId })),
    ).toMatchObject({ unlinkedActivityId: ride.eventId });
  });

  it("never mixes one coached athlete's activity with another's session", async () => {
    // The fixture's athlete also coaches COACH_ATHLETE_ID: both calendars
    // are theirs to change, but not to cross
    const { call } = await connect(athlete);
    const strength = await strengthSession('Strength');
    const coachedRide = await prisma.event.create({
      data: {
        ...activityData('Coached ride', 'mcp-int-spec-link-cross'),
        athleteId: COACH_ATHLETE_ID,
      },
    });

    expect(
      errorOf(
        await call('link_activity', {
          sessionId: strength.eventId,
          activityId: coachedRide.eventId,
        }),
      ),
    ).toMatch(/not found among your activities/);
    expect(await linkedActivityOf(strength.eventId)).toBeNull();
  });

  it('points out swapped ids', async () => {
    const { call } = await connect(athlete);
    const strength = await strengthSession('Strength');
    const ride = await prisma.event.create({
      data: activityData('Ride', 'mcp-int-spec-link-swapped'),
    });

    expect(
      errorOf(
        await call('link_activity', {
          sessionId: ride.eventId,
          activityId: strength.eventId,
        }),
      ),
    ).toMatch(
      /is a recorded activity: link_activity takes the eventId of the planned session/,
    );
    expect(
      errorOf(await call('unlink_activity', { sessionId: ride.eventId })),
    ).toMatch(/is a recorded activity/);
  });

  it('keeps link_activity away from the health-free client', async () => {
    const { client } = await connect(athlete, ['read', 'write'], 'chatgpt');
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).not.toContain('link_activity');
    expect(names).not.toContain('unlink_activity');
  });

  it('tells an agent how to correct a wrong target', async () => {
    const { call } = await connect(athlete);
    const plan = (target: object) =>
      call('plan_sessions', {
        sessions: [
          {
            date: '2026-10-27',
            name: 'Tempo',
            sport: 'RUNNING',
            workoutSteps: [
              { kind: 'work', durationSeconds: 600, targets: [target] },
            ],
          },
        ],
      });
    const error = errorOf(await plan({ type: 'pace', min: 4.35 }));
    expect(error).toContain('min cannot be 4.35');
    expect(error).toContain('m:ss per km');
    expect(errorOf(await plan({ type: 'speed', min: 12 }))).toContain(
      'Use one of zone, pace, heart_rate',
    );
  });

  it('plans sessions at local times, with their structured workouts', async () => {
    const { call } = await connect(athlete);
    const result = data<{ items: Record<string, unknown>[] }>(
      await call('plan_sessions', {
        sessions: [
          {
            date: '2026-10-27',
            time: '18:30',
            name: 'Threshold',
            sport: 'RUNNING',
            rpe: 8,
            description: 'Steady effort',
            workoutSteps: [
              {
                kind: 'warmup',
                durationSeconds: 900,
                targets: [{ type: 'zone', zoneId: 2201 }],
              },
              {
                kind: 'repeat',
                times: 3,
                steps: [
                  {
                    kind: 'work',
                    durationSeconds: 600,
                    targets: [{ type: 'pace', min: '4:10', max: '4:00' }],
                  },
                  { kind: 'recovery', durationSeconds: 120 },
                ],
              },
              { kind: 'cooldown', durationSeconds: 600 },
            ],
          },
          {
            type: 'race',
            date: '2026-11-15',
            name: '10 km',
            sport: 'RUNNING',
            distanceKm: 10,
            priority: 'A',
          },
          { type: 'note', date: '2026-10-28', name: 'Rest well' },
        ],
      }),
    );

    expect(
      result.items.map((item) => [item.type, item.date, item.start]),
    ).toEqual([
      // After the end of summer time: UTC+1
      ['training', '2026-10-27', '2026-10-27T18:30+01:00'],
      ['note', '2026-10-28', '2026-10-28T12:00+01:00'],
      ['race', '2026-11-15', '2026-11-15T12:00+01:00'],
    ]);
    expect(result.items[0]).toMatchObject({
      // 15 + 3 × 12 + 10 minutes
      plannedMinutes: 61,
      plannedRpe: 8,
      workout:
        'warmup 15min @ Z1 (heartrate) · 3×(work 10min @ 4:10-4:00/km, recovery 2min) · cooldown 10min',
    });

    const stored = await prisma.event.findFirstOrThrow({
      where: { name: 'Threshold' },
      include: {
        training: {
          include: {
            workout: {
              include: {
                steps: {
                  include: {
                    targets: true,
                    repeatBlock: {
                      include: { childSteps: { include: { targets: true } } },
                    },
                  },
                  orderBy: { orderIndex: 'asc' },
                },
              },
            },
          },
        },
      },
    });
    expect(stored.startDate.toISOString()).toBe('2026-10-27T17:30:00.000Z');
    expect(stored.training).toMatchObject({ goalDuration: 3660, goalRpe: 0.8 });
    const [warmup, repeat] = stored.training!.workout!.steps;
    expect(warmup.targets[0]).toMatchObject({
      targetType: 'ZONE',
      targetValue: 2201,
    });
    expect(repeat.repeatBlock?.repetitions).toBe(3);
    const pace = repeat.repeatBlock!.childSteps.find(
      (step) => step.stepType === 'INTERVAL_ACTIVE',
    )!.targets[0];
    expect(pace.targetMin).toBeCloseTo(1000 / 250);
    expect(pace.targetMax).toBeCloseTo(1000 / 240);

    // The session reads back in the format it was written
    const session = data<{ workoutSteps: unknown[] }>(
      await call('get_session', { eventId: stored.eventId }),
    );
    expect(session.workoutSteps[1]).toEqual({
      kind: 'repeat',
      times: 3,
      steps: [
        {
          kind: 'work',
          durationSeconds: 600,
          targets: [{ type: 'pace', min: '4:10', max: '4:00' }],
        },
        { kind: 'recovery', durationSeconds: 120 },
      ],
    });
  });

  it('reads capacities with the figures of the statistics page', async () => {
    const { call } = await connect(athlete);
    const result = data<{
      verticalSpeedBySlope: unknown[];
      heartRateByOutput: { unit: string };
    }>(await call('get_capacities', { sport: 'RUNNING' }));
    expect(result.verticalSpeedBySlope).toEqual([]);
    expect(result.heartRateByOutput.unit).toBe('km/h');
  });

  it('reads the ground contact drift of runs with the capacities', async () => {
    await prisma.eventActivity.update({
      where: { eventActivityId: 3501 },
      data: { sport: 'RUNNING' },
    });
    await prisma.activityProfileBin.create({
      data: {
        eventActivityId: 3501,
        kind: 'DRIFT_GROUND_CONTACT',
        bin: 0,
        seconds: 3600,
        value: 10,
      },
    });
    const { call } = await connect(athlete);
    const { drift } = data<{ drift: { kind: string }[] }>(
      await call('get_capacities', {
        sport: 'RUNNING',
        from: '2000-01-01',
      }),
    );
    expect(drift.map(({ kind }) => kind)).toContain('DRIFT_GROUND_CONTACT');
  });

  it('reads the performance block from the records of each window', async () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
    const best = (distance: number, value: number, date: Date) => ({
      type: 'SPEED' as const,
      distance,
      value,
      date,
      athleteId: DELETED_ATHLETE_ID,
      // The fixture's run
      eventActivityId: 3501,
    });
    await prisma.record.deleteMany();
    await prisma.record.createMany({
      data: [
        best(1000, 220, daysAgo(20)),
        best(1500, 345, daysAgo(20)),
        best(3000, 735, daysAgo(20)),
        best(5000, 1546, daysAgo(30)),
        // Faster, but older than the 12 months of the predictions
        best(5000, 1400, daysAgo(500)),
        best(10000, 3150, daysAgo(500)),
      ],
    });
    const { call } = await connect(athlete);
    const read = async (args: Record<string, unknown>) =>
      data<{ performance: Record<string, unknown> }>(
        await call('get_capacities', args),
      ).performance;

    const running = await read({ sport: 'RUNNING' });
    expect(running).toMatchObject({
      critical: { kind: 'speed', verdict: 'estimate' },
      predictions: {
        verdict: 'estimate',
        anchor: { distanceKm: 5, seconds: 1546, display: '25:46' },
        races: [
          { distanceKm: 10, fast: 3179, slow: 3268 },
          { distanceKm: 21.098 },
          { distanceKm: 42.195, fastExponent: 1.07, slowExponent: 1.15 },
        ],
      },
      coherence: {
        verdict: 'estimate',
        anchor: { distanceKm: 1, seconds: 220 },
        records: [
          { distanceKm: 1.5 },
          { distanceKm: 3 },
          // The all-time 5 km, not the one of the last 12 months
          { distanceKm: 5, actual: '4:40' },
          { distanceKm: 10, actual: '5:15' },
        ],
      },
    });

    // The period moves the critical fit only
    const old = await read({
      sport: 'RUNNING',
      from: '2020-01-01',
      to: '2020-12-31',
    });
    expect(old.critical).toBeNull();
    expect(old.predictions).toEqual(running.predictions);

    expect(await read({ sport: 'TRAIL_RUNNING' })).toEqual({
      critical: null,
      predictions: null,
      coherence: null,
    });
  });

  it("keeps a race's place and links, and reads them in the calendar", async () => {
    const { call } = await connect(athlete);
    const [race] = data<{ items: { eventId: number }[] }>(
      await call('plan_sessions', {
        sessions: [
          {
            type: 'race',
            date: '2026-11-15',
            name: 'Lake trail',
            sport: 'TRAIL_RUNNING',
            location: 'Annecy',
            links: [{ label: 'Website', url: 'https://example.com/race' }],
          },
        ],
      }),
    ).items;

    const calendar = data<{ items: Record<string, unknown>[] }>(
      await call('get_calendar', { from: '2026-11-15', to: '2026-11-15' }),
    );
    expect(calendar.items[0]).toMatchObject({
      location: 'Annecy',
      links: [{ label: 'Website', url: 'https://example.com/race' }],
    });

    await call('update_session', {
      eventId: race.eventId,
      links: [{ label: 'Results', url: 'https://example.com/results' }],
    });
    const stored = await prisma.eventCompetition.findFirstOrThrow({
      where: { eventId: race.eventId },
    });
    expect(stored).toMatchObject({
      locationName: 'Annecy',
      links: [{ label: 'Results', url: 'https://example.com/results' }],
    });

    expect(
      errorOf(
        await call('update_session', {
          eventId: race.eventId,
          links: [{ label: 'Plain', url: 'http://example.com' }],
        }),
      ),
    ).toContain('https');
    expect(
      errorOf(
        await call('plan_sessions', {
          sessions: [
            {
              date: '2026-11-10',
              name: 'Easy',
              sport: 'RUNNING',
              location: 'Annecy',
            },
          ],
        }),
      ),
    ).toContain('for races only');
  });

  it('saves nothing when one session is wrong, and says what is', async () => {
    const { call } = await connect(athlete);
    const before = await prisma.event.count();
    const message = errorOf(
      await call('plan_sessions', {
        sessions: [
          { date: '2026-10-27', name: 'Fine', sport: 'RUNNING' },
          {
            date: '2026-10-28',
            name: 'Foreign zone',
            sport: 'RUNNING',
            workoutSteps: [
              { kind: 'steady', targets: [{ type: 'zone', zoneId: 2203 }] },
            ],
          },
          { date: '2026-10-29', name: 'No sport' },
        ],
      }),
    );
    expect(message).toContain('sessions[1]: zone 2203');
    expect(message).toContain('sessions[2]: sport is required');
    expect(message).toContain('Nothing was saved');
    expect(await prisma.event.count()).toBe(before);
  });

  it("reads a coach's own custom measures, never another coach's", async () => {
    const measure = (coachUserId: number, name: string, value: number) =>
      prisma.customMetric.create({
        data: {
          coachUserId,
          name,
          unit: 'cm',
          direction: 'UP',
          values: {
            create: {
              athleteId: DELETED_ATHLETE_ID,
              date: new Date('2026-10-01'),
              value,
            },
          },
        },
      });
    await measure(COACH_USER_ID, 'CMJ', 41.5);
    await measure(DELETED_USER_ID, 'Grip', 50);
    const { call } = await connect({
      userId: COACH_USER_ID,
      email: 'coach@example.com',
      athlete: { athleteId: COACH_ATHLETE_ID },
      coachAthletes: [{ athleteId: DELETED_ATHLETE_ID }],
    } as AuthUser);

    const read = data<{ measures: unknown[] }>(
      await call('get_custom_metrics', {
        athleteId: DELETED_ATHLETE_ID,
        from: '2026-09-01',
        to: '2026-10-05',
      }),
    );
    expect(read.measures).toEqual([
      {
        name: 'CMJ',
        unit: 'cm',
        direction: 'UP',
        coach: expect.any(String),
        values: [{ date: '2026-10-01', value: 41.5 }],
      },
    ]);
  });

  it("works on a coached athlete's calendar, never on a stranger's", async () => {
    const coach = {
      userId: COACH_USER_ID,
      email: 'coach@example.com',
      athlete: { athleteId: COACH_ATHLETE_ID },
      coachAthletes: [{ athleteId: DELETED_ATHLETE_ID }],
    } as AuthUser;
    const { call } = await connect(coach);

    const athletes = data<{
      athletes: { athleteId: number; isYou: boolean }[];
    }>(await call('list_athletes'));
    expect(
      athletes.athletes.map((entry) => [entry.athleteId, entry.isYou]),
    ).toEqual([
      [COACH_ATHLETE_ID, true],
      [DELETED_ATHLETE_ID, false],
    ]);

    const planned = data<{ items: { eventId: number }[] }>(
      await call('plan_sessions', {
        athleteId: DELETED_ATHLETE_ID,
        sessions: [
          { date: '2026-10-27', name: 'From the coach', sport: 'CYCLING' },
        ],
      }),
    );
    expect(
      (
        await prisma.event.findUniqueOrThrow({
          where: { eventId: planned.items[0].eventId },
        })
      ).athleteId,
    ).toBe(DELETED_ATHLETE_ID);

    expect(
      errorOf(
        await call('get_calendar', {
          athleteId: STRANGER_ATHLETE_ID,
          from: '2026-10-01',
          to: '2026-10-31',
        }),
      ),
    ).toContain(`No access to athlete ${STRANGER_ATHLETE_ID}`);
    expect(
      errorOf(
        await call('plan_sessions', {
          athleteId: STRANGER_ATHLETE_ID,
          sessions: [
            { date: '2026-10-27', name: 'Intrusion', sport: 'RUNNING' },
          ],
        }),
      ),
    ).toContain('No access');
    const strangers = await prisma.event.create({
      data: {
        name: 'Private',
        type: 'NOTE',
        startDate: new Date(),
        endDate: new Date(),
        athleteId: STRANGER_ATHLETE_ID,
        note: { create: { description: 'x' } },
      },
    });
    expect(
      errorOf(await call('get_session', { eventId: strangers.eventId })),
    ).toContain('not found');
    expect(
      errorOf(await call('delete_sessions', { eventIds: [strangers.eventId] })),
    ).toContain('not found');
    expect(
      errorOf(
        await call('apply_zone_model', {
          athleteId: STRANGER_ATHLETE_ID,
          sport: 'RUNNING',
          metric: 'HR_THRESHOLD',
          threshold: 172,
        }),
      ),
    ).toContain('No access');
    expect(
      errorOf(
        await call('set_training_zones', {
          athleteId: STRANGER_ATHLETE_ID,
          type: 'HEARTRATE',
          sports: ['RUNNING'],
          zones: [{ min: 1, max: 2 }],
        }),
      ),
    ).toContain('No access');
  });

  it("copies a coach's sessions to their athletes, saying what each lacks", async () => {
    const coach = {
      userId: COACH_USER_ID,
      email: 'coach@example.com',
      athlete: { athleteId: COACH_ATHLETE_ID },
      coachAthletes: [{ athleteId: DELETED_ATHLETE_ID }],
    } as AuthUser;
    const { call } = await connect(coach);
    const planned = data<{ items: { eventId: number }[] }>(
      await call('plan_sessions', {
        sessions: [
          { date: '2026-12-01', time: '07:00', name: 'Easy', sport: 'RUNNING' },
          { date: '2026-12-03', time: '07:00', name: 'Long', sport: 'RUNNING' },
        ],
      }),
    );

    const copied = data<{
      batchId: string;
      created: number;
      athletes: { athleteId: number }[];
    }>(
      await call('copy_sessions_to_athletes', {
        eventIds: planned.items.map((item) => item.eventId),
        athleteIds: [DELETED_ATHLETE_ID],
        date: '2026-12-08',
        time: '18:00',
      }),
    );
    expect(copied.created).toBe(2);
    expect(copied.batchId).toBeTruthy();
    expect(copied.athletes.map((row) => row.athleteId)).toEqual([
      DELETED_ATHLETE_ID,
    ]);
    const theirs = await prisma.event.findMany({
      where: { athleteId: DELETED_ATHLETE_ID, name: { in: ['Easy', 'Long'] } },
      orderBy: { startDate: 'asc' },
    });
    // Two days apart, as planned, at the time asked in Paris
    expect(theirs.map((event) => event.startDate.toISOString())).toEqual([
      '2026-12-08T17:00:00.000Z',
      '2026-12-10T17:00:00.000Z',
    ]);

    expect(
      errorOf(
        await call('copy_sessions_to_athletes', {
          eventIds: [planned.items[0].eventId],
          athleteIds: [STRANGER_ATHLETE_ID],
          date: '2026-12-08',
        }),
      ),
    ).not.toBe('');
    expect(
      await prisma.event.count({ where: { athleteId: STRANGER_ATHLETE_ID } }),
    ).toBe(0);
  });

  it('keeps history: done sessions and activities are not deleted', async () => {
    const { call } = await connect(athlete);
    expect(
      errorOf(await call('delete_sessions', { eventIds: [3001] })),
    ).toContain('done sessions are kept');
    expect(
      errorOf(await call('delete_sessions', { eventIds: [3002] })),
    ).toContain('recorded activities cannot be changed');
    // Nor the events behind workout templates
    expect(
      errorOf(await call('delete_sessions', { eventIds: [3005] })),
    ).toContain('not found');
    expect(
      await prisma.event.count({
        where: { eventId: { in: [3001, 3002, 3005] } },
      }),
    ).toBe(3);
  });

  it('moves, repeats and edits a session and the following ones', async () => {
    const { call } = await connect(athlete);
    const [easy] = data<{ items: { eventId: number }[] }>(
      await call('plan_sessions', {
        sessions: [
          {
            date: '2026-10-06',
            time: '07:00',
            name: 'Easy',
            sport: 'RUNNING',
            durationMinutes: 45,
          },
        ],
      }),
    ).items;

    const moved = data<{ items: { start: string }[] }>(
      await call('move_sessions', { eventIds: [easy.eventId], days: 1 }),
    );
    expect(moved.items[0].start).toBe('2026-10-07T07:00+02:00');

    const occurrences = data<{ items: { eventId: number; start: string }[] }>(
      await call('repeat_session', {
        eventId: easy.eventId,
        until: '2026-10-28',
      }),
    ).items;
    // Same local time after the end of summer time
    expect(occurrences.map((item) => item.start)).toEqual([
      '2026-10-14T07:00+02:00',
      '2026-10-21T07:00+02:00',
      '2026-10-28T07:00+01:00',
    ]);

    const edited = data<{ items: { name: string; start: string }[] }>(
      await call('update_session', {
        eventId: occurrences[1].eventId,
        scope: 'following',
        name: 'Easy evening',
        time: '19:00',
      }),
    ).items;
    expect(edited.map((item) => [item.name, item.start])).toEqual([
      ['Easy evening', '2026-10-21T19:00+02:00'],
      ['Easy evening', '2026-10-28T19:00+01:00'],
    ]);

    expect(
      data(
        await call('delete_sessions', {
          eventIds: [occurrences[0].eventId],
          scope: 'following',
        }),
      ),
    ).toEqual({ deleted: 3 });
    expect(
      await prisma.event.count({ where: { name: { startsWith: 'Easy' } } }),
    ).toBe(1);
  });

  it('keeps a duration set apart from the workout when the steps change', async () => {
    const { call } = await connect(athlete);
    const steps = (minutes: number) => [
      { kind: 'steady', durationSeconds: minutes * 60 },
    ];
    const [byHand, following] = data<{ items: { eventId: number }[] }>(
      await call('plan_sessions', {
        sessions: [
          {
            date: '2026-10-08',
            name: 'Swim 45',
            sport: 'SWIMMING',
            durationMinutes: 45,
            workoutSteps: steps(24),
          },
          {
            date: '2026-10-09',
            name: 'Swim steps',
            sport: 'SWIMMING',
            workoutSteps: steps(24),
          },
        ],
      }),
    ).items;

    for (const session of [byHand, following]) {
      await call('update_session', {
        eventId: session.eventId,
        workoutSteps: steps(30),
      });
    }
    const goalOf = async (eventId: number) =>
      (await prisma.eventTraining.findUniqueOrThrow({ where: { eventId } }))
        .goalDuration;
    expect(await goalOf(byHand.eventId)).toBe(45 * 60);
    expect(await goalOf(following.eventId)).toBe(30 * 60);
  });

  it('reads a strength session, writes it back unchanged', async () => {
    const { call } = await connect(athlete);
    const squat = {
      exerciseRef: 'c:barbell-full-squat',
      name: 'Barbell full squat',
      tempo: '3-1-X-0',
      side: null,
      notes: null,
    };
    const steps = strengthSteps([
      {
        kind: 'exercise',
        exercise: {
          ...squat,
          sets: [1, 2, 3].map(() => ({
            work: { type: WORKOUT_DURATION_TYPE.REPS as const, value: 5 },
            load: 61.2349,
            rpe: 8,
            rest: 90,
          })),
        },
      },
      {
        kind: 'group',
        group: WORKOUT_REPEAT_KIND.EMOM,
        name: 'Finisher',
        rounds: 8,
        intervalSeconds: 60,
        timeCapSeconds: null,
        roundRest: null,
        exercises: ['c:burpee', 'c:pull-up'].map((ref) => ({
          ...squat,
          exerciseRef: ref,
          tempo: null,
          side: EXERCISE_SIDE.EACH,
          sets: [
            {
              work: { type: WORKOUT_DURATION_TYPE.REPS as const, value: 6 },
              load: null,
              rpe: null,
              rest: null,
            },
          ],
        })),
      },
      // A pyramid: sets that differ, each with its rest
      {
        kind: 'exercise',
        exercise: {
          ...squat,
          exerciseRef: 'c:barbell-bench-press',
          name: 'Bench press',
          tempo: null,
          sets: [
            [10, 60],
            [8, 70],
            [6, 80],
          ].map(([value, load]) => ({
            work: { type: WORKOUT_DURATION_TYPE.REPS as const, value },
            load,
            rpe: null,
            rest: 120,
          })),
        },
      },
      // A superset with a rest between its exercises and between rounds
      {
        kind: 'group',
        group: WORKOUT_REPEAT_KIND.SUPERSET,
        name: null,
        rounds: 4,
        intervalSeconds: null,
        timeCapSeconds: null,
        roundRest: 60,
        exercises: [
          ['c:pull-up', 8, 15],
          ['c:push-up', 15, null],
        ].map(([ref, value, rest]) => ({
          ...squat,
          exerciseRef: ref as string,
          tempo: null,
          sets: [
            {
              work: {
                type: WORKOUT_DURATION_TYPE.REPS as const,
                value: value as number,
              },
              load: null,
              rpe: null,
              rest: rest as number | null,
            },
          ],
        })),
      },
    ]);
    const { eventId } = await prisma.event.create({
      data: {
        name: 'Strength',
        type: 'TRAINING',
        startDate: new Date('2026-10-12T16:00:00Z'),
        endDate: new Date('2026-10-12T17:00:00Z'),
        athleteId: DELETED_ATHLETE_ID,
        training: {
          create: {
            sport: 'STRENGTH',
            workout: { create: mapWorkoutDtoToPrisma({ steps }) },
          },
        },
      },
    });
    // Without ids, targets in no set order: what is stored, not where
    const rowsOf = async () => {
      const { workout } = await prisma.eventTraining.findUniqueOrThrow({
        where: { eventId },
        select: { workout: { include: WORKOUT_STEPS_INCLUDE } },
      });
      const clean = (value: unknown, key = ''): unknown => {
        if (Array.isArray(value)) {
          const items = value.map((entry) => clean(entry));
          // Steps keep their order; targets have none
          return key === 'targets'
            ? items.sort((a, b) =>
                JSON.stringify(a).localeCompare(JSON.stringify(b)),
              )
            : items;
        }
        if (value && typeof value === 'object' && !(value instanceof Date)) {
          return Object.fromEntries(
            Object.entries(value)
              .filter(([name]) => !/Id$|^(createdAt|updatedAt)$/.test(name))
              .map(([name, entry]) => [name, clean(entry, name)]),
          );
        }
        return value;
      };
      return clean(workout?.steps);
    };
    const before = await rowsOf();

    const { workoutSteps } = data<{ workoutSteps: unknown[] }>(
      await call('get_session', { eventId }),
    );
    expect(workoutSteps.map((item) => (item as { kind: string }).kind)).toEqual(
      ['exercise', 'group', 'exercise', 'group'],
    );
    data(await call('update_session', { eventId, workoutSteps }));

    expect(await rowsOf()).toEqual(before);
  });

  /** Custom exercises of the athlete, their coach and a stranger */
  async function customExercises() {
    const make = async (userId: number, name: string) =>
      `u:${
        (
          await prisma.customExercise.create({
            data: { name, userId, bodyPart: 'chest', instructions: 'Press' },
          })
        ).customExerciseId
      }`;
    return {
      own: await make(DELETED_USER_ID, 'Own press'),
      coachs: await make(COACH_USER_ID, 'Coach press'),
      strangers: await make(STRANGER_USER_ID, 'Stranger press'),
    };
  }

  /** What a session stores for its exercises: ref and name of each step */
  async function storedExercises(eventId: number) {
    const { workout } = await prisma.eventTraining.findUniqueOrThrow({
      where: { eventId },
      select: { workout: { include: WORKOUT_STEPS_INCLUDE } },
    });
    return (workout?.steps ?? []).map((step) => [step.exerciseRef, step.name]);
  }

  const set = { work: { type: 'REPS', value: 5 } };
  const strength = (...refs: string[]) =>
    refs.map((exerciseRef) => ({
      kind: 'exercise',
      exercise: { exerciseRef, sets: [set] },
    }));

  it('lists the exercise library to read-only agents, with the custom exercises they may read', async () => {
    const mine = await customExercises();
    const reader = await connect(athlete, ['read']);
    const tools = (await reader.client.listTools()).tools;
    for (const name of ['list_exercises', 'get_exercise']) {
      expect(
        tools.find((tool) => tool.name === name)?.annotations,
      ).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    }

    const listed = data<{
      count: number;
      exercises: { exerciseRef: string; name: string; custom?: boolean }[];
    }>(await reader.call('list_exercises', { query: 'press', limit: 100 }));
    const custom = listed.exercises.filter((exercise) => exercise.custom);
    expect(custom.map((exercise) => exercise.exerciseRef).sort()).toEqual(
      [mine.own, mine.coachs].sort(),
    );
    // Custom exercises come first, then the catalog
    expect(listed.exercises.slice(0, 2).every((entry) => entry.custom)).toBe(
      true,
    );
    expect(listed.exercises.map((entry) => entry.exerciseRef)).not.toContain(
      mine.strangers,
    );
    expect(listed.count).toBeGreaterThan(2);

    const coach = await connect(
      {
        userId: COACH_USER_ID,
        email: 'coach@example.com',
        athlete: { athleteId: COACH_ATHLETE_ID },
        coachAthletes: [{ athleteId: DELETED_ATHLETE_ID }],
      } as AuthUser,
      ['read'],
    );
    const coachList = data<{ exercises: { exerciseRef: string }[] }>(
      await coach.call('list_exercises', { query: 'press', limit: 100 }),
    );
    const seen = coachList.exercises.map((entry) => entry.exerciseRef);
    expect(seen).toEqual(expect.arrayContaining([mine.own, mine.coachs]));
    expect(seen).not.toContain(mine.strangers);

    const detail = data<Record<string, unknown>>(
      await reader.call('get_exercise', { exerciseRef: mine.coachs }),
    );
    expect(detail).toMatchObject({
      name: 'Coach press',
      instructions: 'Press',
      custom: true,
    });
    expect(
      errorOf(
        await reader.call('get_exercise', { exerciseRef: mine.strangers }),
      ),
    ).toBe(
      `unknown exerciseRef "${mine.strangers}": use list_exercises for valid refs`,
    );
    expect(
      data(await reader.call('get_exercise', { exerciseRef: 'c:burpee' })),
    ).toMatchObject({ name: 'Burpee' });
  });

  it('does not share custom exercises between two athletes of one coach', async () => {
    const SIBLING_USER_ID = 1004;
    const SIBLING_ATHLETE_ID = 2004;
    // The fixture links both ways (the athlete also "coaches" their coach):
    // keep one row, coach -> athlete, so that each half of the lookup is
    // needed to see the other's exercises
    await prisma.coachAthlete.deleteMany({
      where: { userId: DELETED_USER_ID },
    });
    await prisma.$executeRawUnsafe(
      `INSERT INTO "user" (user_id, email, password, first_name, last_name, updated_at) VALUES (${SIBLING_USER_ID}, 'sibling@example.com', 'x', 'Sib', 'Ling', now())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO athlete (athlete_id, user_id, updated_at) VALUES (${SIBLING_ATHLETE_ID}, ${SIBLING_USER_ID}, now())`,
    );
    await prisma.$executeRawUnsafe(
      `INSERT INTO coach_athlete (user_id, athlete_id, updated_at) VALUES (${COACH_USER_ID}, ${SIBLING_ATHLETE_ID}, now())`,
    );
    const mine = await customExercises();
    const siblings = `u:${
      (
        await prisma.customExercise.create({
          data: {
            name: 'Sibling press',
            userId: SIBLING_USER_ID,
            bodyPart: 'chest',
            instructions: 'Press',
          },
        })
      ).customExerciseId
    }`;

    const refsOf = async (user: AuthUser) => {
      const { call } = await connect(user, ['read']);
      return data<{ exercises: { exerciseRef: string }[] }>(
        await call('list_exercises', { query: 'press', limit: 100 }),
      ).exercises.map((entry) => entry.exerciseRef);
    };

    // The athlete reads their coach's, not their coach's other athlete's
    const asAthlete = await refsOf(athlete);
    expect(asAthlete).toEqual(expect.arrayContaining([mine.own, mine.coachs]));
    expect(asAthlete).not.toContain(siblings);
    expect(asAthlete).not.toContain(mine.strangers);

    const reader = await connect(athlete, ['read']);
    expect(
      errorOf(await reader.call('get_exercise', { exerciseRef: siblings })),
    ).toBe(
      `unknown exerciseRef "${siblings}": use list_exercises for valid refs`,
    );

    const writer = await connect(athlete);
    const before = await prisma.event.count();
    expect(
      errorOf(
        await writer.call('plan_sessions', {
          sessions: [
            {
              date: '2026-10-27',
              name: 'Press',
              sport: 'STRENGTH',
              workoutSteps: strength(siblings),
            },
          ],
        }),
      ),
    ).toContain(`unknown exerciseRef "${siblings}"`);
    expect(await prisma.event.count()).toBe(before);

    // The coach reads their own athletes': both
    const asCoach = await refsOf({
      userId: COACH_USER_ID,
      email: 'coach@example.com',
      athlete: { athleteId: COACH_ATHLETE_ID },
      coachAthletes: [
        { athleteId: DELETED_ATHLETE_ID },
        { athleteId: SIBLING_ATHLETE_ID },
      ],
    } as AuthUser);
    expect(asCoach).toEqual(
      expect.arrayContaining([mine.own, mine.coachs, siblings]),
    );
    expect(asCoach).not.toContain(mine.strangers);
  });

  it('refuses an empty exerciseRef, saving and changing nothing', async () => {
    const { call } = await connect(athlete);
    const refused = async (promise: Promise<ToolResult>) => {
      // Refused by the input schema: an error result, or a protocol error
      const result = await promise.catch(() => undefined);
      if (result) expect(result.isError).toBe(true);
    };

    const before = await prisma.event.count();
    await refused(
      call('plan_sessions', {
        sessions: [
          {
            date: '2026-10-27',
            name: 'Empty',
            sport: 'STRENGTH',
            workoutSteps: strength(''),
          },
        ],
      }),
    );
    expect(await prisma.event.count()).toBe(before);

    const planned = data<{ items: { eventId: number }[] }>(
      await call('plan_sessions', {
        sessions: [
          {
            date: '2026-10-27',
            name: 'Strength',
            sport: 'STRENGTH',
            workoutSteps: strength('c:burpee'),
          },
        ],
      }),
    );
    const { eventId } = planned.items[0];
    const stored = await storedExercises(eventId);
    await refused(
      call('update_session', { eventId, workoutSteps: strength('') }),
    );
    await refused(
      call('update_session', {
        eventId,
        workoutSteps: [{ kind: 'work', reps: 5, exerciseRef: '' }],
      }),
    );
    expect(await storedExercises(eventId)).toEqual(stored);
    expect(await prisma.event.count()).toBe(before + 1);
  });

  it('reports a bad zone and a bad exercise together, and loads custom exercises once', async () => {
    const { own } = await customExercises();
    const list = jest.spyOn(CustomExerciseService.prototype, 'list');
    try {
      const { call } = await connect(athlete);
      const before = await prisma.event.count();
      const message = errorOf(
        await call('plan_sessions', {
          sessions: [
            {
              date: '2026-10-27',
              name: 'Both wrong',
              sport: 'STRENGTH',
              workoutSteps: [
                {
                  kind: 'work',
                  durationSeconds: 60,
                  targets: [{ type: 'zone', zoneId: 999999 }],
                },
                ...strength('c:back-squatt'),
              ],
            },
            {
              date: '2026-10-28',
              name: 'Fine',
              sport: 'STRENGTH',
              workoutSteps: strength(own),
            },
            {
              date: '2026-10-29',
              name: 'Fine too',
              sport: 'STRENGTH',
              workoutSteps: strength(own, 'u:98765'),
            },
          ],
        }),
      );
      expect(message).toContain(
        'sessions[0]: zone 999999 is not one of the athlete',
      );
      expect(message).toContain(
        'sessions[0]: unknown exerciseRef "c:back-squatt"',
      );
      expect(message).toContain('sessions[2]: unknown exerciseRef "u:98765"');
      expect(message).not.toContain('sessions[1]');
      expect(await prisma.event.count()).toBe(before);
      expect(list).toHaveBeenCalledTimes(1);
    } finally {
      list.mockRestore();
    }
  });

  it('names flat steps that have a ref', async () => {
    const { call } = await connect(athlete);
    const planned = data<{ items: { eventId: number }[] }>(
      await call('plan_sessions', {
        sessions: [
          {
            date: '2026-10-27',
            name: 'Flat',
            sport: 'STRENGTH',
            workoutSteps: [{ kind: 'work', reps: 5, exerciseRef: 'c:burpee' }],
          },
        ],
      }),
    );
    expect(await storedExercises(planned.items[0].eventId)).toEqual([
      ['c:burpee', 'Burpee'],
    ]);
  });

  it('refuses unknown exercises when planning, saving nothing', async () => {
    const { strangers } = await customExercises();
    const { call } = await connect(athlete);
    const before = await prisma.event.count();
    const message = errorOf(
      await call('plan_sessions', {
        sessions: [
          { date: '2026-10-27', name: 'Fine', sport: 'STRENGTH' },
          {
            date: '2026-10-28',
            name: 'Typo',
            sport: 'STRENGTH',
            workoutSteps: strength('c:burpee', 'c:back-squatt', strangers),
          },
        ],
      }),
    );
    expect(message).toContain(
      `sessions[1]: unknown exerciseRef "c:back-squatt", "${strangers}": use list_exercises for valid refs`,
    );
    expect(message).toContain('Nothing was saved');
    expect(await prisma.event.count()).toBe(before);
  });

  it('fills exercise names from the catalog and custom exercises, and keeps a given one', async () => {
    const { own } = await customExercises();
    const { call } = await connect(athlete);
    const planned = data<{ items: { eventId: number }[] }>(
      await call('plan_sessions', {
        sessions: [
          {
            date: '2026-10-27',
            name: 'Strength',
            sport: 'STRENGTH',
            workoutSteps: [
              ...strength('c:burpee', own),
              {
                kind: 'exercise',
                exercise: {
                  exerciseRef: 'c:pull-up',
                  name: 'Strict pull-up',
                  sets: [set],
                },
              },
            ],
          },
        ],
      }),
    );
    expect(await storedExercises(planned.items[0].eventId)).toEqual([
      ['c:burpee', 'Burpee'],
      [own, 'Own press'],
      ['c:pull-up', 'Strict pull-up'],
    ]);
  });

  it('keeps exercises a session already stores when it is changed, but no new unknown ones', async () => {
    const { strangers } = await customExercises();
    // Planned when this exercise still existed, or written by another coach
    const gone = 'u:98765';
    const steps = strengthSteps(
      [gone, strangers].map((exerciseRef) => ({
        kind: 'exercise' as const,
        exercise: {
          exerciseRef,
          name: 'Kept name',
          sets: [
            {
              work: { type: WORKOUT_DURATION_TYPE.REPS as const, value: 5 },
              load: null,
              rpe: null,
              rest: null,
            },
          ],
          tempo: null,
          side: null,
          notes: null,
        },
      })),
    );
    const { eventId } = await prisma.event.create({
      data: {
        name: 'Strength',
        type: 'TRAINING',
        startDate: new Date('2026-10-12T16:00:00Z'),
        endDate: new Date('2026-10-12T17:00:00Z'),
        athleteId: DELETED_ATHLETE_ID,
        training: {
          create: {
            sport: 'STRENGTH',
            workout: { create: mapWorkoutDtoToPrisma({ steps }) },
          },
        },
      },
    });
    const { call } = await connect(athlete);
    const { workoutSteps } = data<{ workoutSteps: unknown[] }>(
      await call('get_session', { eventId }),
    );
    data(await call('update_session', { eventId, workoutSteps }));
    expect(await storedExercises(eventId)).toEqual([
      [gone, 'Kept name'],
      [strangers, 'Kept name'],
    ]);

    expect(
      errorOf(
        await call('update_session', {
          eventId,
          workoutSteps: strength(gone, 'u:98766'),
        }),
      ),
    ).toBe('unknown exerciseRef "u:98766": use list_exercises for valid refs');
    expect(await storedExercises(eventId)).toHaveLength(2);

    // A kept ref sent without a name keeps the name stored, not "u:98765"
    data(
      await call('update_session', { eventId, workoutSteps: strength(gone) }),
    );
    expect(await storedExercises(eventId)).toEqual([[gone, 'Kept name']]);

    // The same on a flat step and on the child of a repeat, which have no
    // name to fall back on but the one stored
    data(
      await call('update_session', {
        eventId,
        workoutSteps: [
          { kind: 'work', reps: 5, exerciseRef: gone },
          {
            kind: 'repeat',
            times: 2,
            steps: [{ kind: 'work', reps: 5, exerciseRef: gone }],
          },
        ],
      }),
    );
    const { workout } = await prisma.eventTraining.findUniqueOrThrow({
      where: { eventId },
      select: { workout: { include: WORKOUT_STEPS_INCLUDE } },
    });
    const [flat, repeat] = workout?.steps ?? [];
    expect([flat.exerciseRef, flat.name]).toEqual([gone, 'Kept name']);
    expect(
      repeat.repeatBlock?.childSteps.map((child) => [
        child.exerciseRef,
        child.name,
      ]),
    ).toEqual([[gone, 'Kept name']]);
  });

  it('still lets the app and REST store a well-formed ref the catalog lacks', async () => {
    const created = await events.createEvent(athlete, {
      type: 'TRAINING',
      name: 'Strength',
      sport: 'STRENGTH',
      description: '',
      startDate: new Date('2026-10-12T16:00:00Z'),
      endDate: new Date('2026-10-12T17:00:00Z'),
      athleteId: DELETED_ATHLETE_ID,
      workout: {
        steps: [
          {
            stepType: 'INTERVAL_ACTIVE',
            name: 'Mystery',
            exerciseRef: 'c:no-such-exercise',
            durationType: 'REPS',
            durationValue: 5,
            targets: [],
          },
        ],
      },
    } as never);
    expect(await storedExercises(created.eventId)).toEqual([
      ['c:no-such-exercise', 'Mystery'],
    ]);
  });

  describe('without health data, for ChatGPT', () => {
    const HEALTH_WORDS = /illness|injur|symptom|pain|fever|hooper|soreness/i;

    beforeEach(async () => {
      await prisma.athleteInjury.create({
        data: {
          athleteId: DELETED_ATHLETE_ID,
          location: 'Left knee',
          painScore: 0.6,
          context: 'Pain on descents',
          status: 'STABLE',
        },
      });
      await prisma.athleteMetric.create({
        data: {
          athleteId: DELETED_ATHLETE_ID,
          type: 'HOOPER_INDEX',
          date: new Date('2026-10-01'),
          value: 14,
        },
      });
      const claude = await connect(athlete);
      data(
        await claude.call('create_period', {
          kind: 'illness',
          startDate: '2030-03-02',
          endDate: '2030-03-08',
          name: 'Flu',
          description: 'Fever and aches',
        }),
      );
    });

    it('shows ChatGPT no illness, injury or pain', async () => {
      const { client, call } = await connect(athlete, undefined, 'chatgpt');

      const tools = (await client.listTools()).tools;
      expect(tools.map((tool) => tool.name)).not.toContain(
        'get_questionnaire_answers',
      );
      expect(tools.map((tool) => tool.name)).not.toContain('get_messages');
      expect(tools.map((tool) => tool.name)).not.toContain(
        'get_custom_metrics',
      );
      // The injury log: the tools write a body part and a pain score
      expect(tools.map((tool) => tool.name)).not.toContain('log_injury');
      expect(tools.map((tool) => tool.name)).not.toContain('update_injury');
      expect(tools.map((tool) => tool.name)).not.toContain('delete_injury');
      for (const tool of tools) {
        expect([tool.name, JSON.stringify(tool)]).not.toEqual([
          tool.name,
          expect.stringMatching(HEALTH_WORDS),
        ]);
      }
      const prompts = (await client.listPrompts()).prompts;
      expect(prompts.map((prompt) => prompt.name)).not.toContain('adapt_plan');
      expect(JSON.stringify(prompts)).not.toMatch(HEALTH_WORDS);
      expect(client.getInstructions()).not.toMatch(HEALTH_WORDS);

      // No includeResolved either: the profile carries no injury to resolve
      const contextTool = tools.find(
        (tool) => tool.name === 'get_athlete_context',
      );
      expect(JSON.stringify(contextTool?.inputSchema)).not.toContain(
        'includeResolved',
      );
      const context = data<{
        injuries?: unknown;
        metrics: { type: string }[];
        periods: unknown[];
      }>(await call('get_athlete_context'));
      expect(context).not.toHaveProperty('injuries');
      expect(context.metrics.map((metric) => metric.type)).not.toContain(
        'HOOPER_INDEX',
      );
      const hidden = {
        periodId: expect.any(Number),
        kind: 'unavailable',
        startDate: '2030-03-02',
        endDate: '2030-03-08',
        color: expect.any(String),
      };
      expect(context.periods).toEqual([hidden]);

      const calendar = data<{ periods: unknown[] }>(
        await call('get_calendar', { from: '2030-03-01', to: '2030-03-31' }),
      );
      expect(calendar.periods).toEqual([hidden]);
      expect(
        (await call('get_metrics', { types: ['HOOPER_INDEX'] })).isError,
      ).toBe(true);

      expect(
        errorOf(
          await call('create_period', {
            kind: 'injury',
            startDate: '2030-04-01',
            endDate: '2030-04-02',
          }),
        ),
      ).toMatch(/kind/);
      const unavailable = data<{ periodId: number }>(
        await call('create_period', {
          kind: 'unavailable',
          startDate: '2030-04-01',
          endDate: '2030-04-02',
        }),
      );
      expect(unavailable).toMatchObject({
        name: 'Unavailable',
        kind: 'unavailable',
      });
      const stored = await prisma.cycle.findUniqueOrThrow({
        where: { cycleId: unavailable.periodId },
      });
      expect(stored.kind).toBe('UNAVAILABLE');
      // Changing an illness keeps it hidden
      const updated = data(
        await call('update_period', {
          periodId: (context.periods[0] as { periodId: number }).periodId,
          endDate: '2030-03-05',
        }),
      );
      expect(updated).not.toHaveProperty('name');
      expect(updated).not.toHaveProperty('description');
      expect(updated).toMatchObject({ kind: 'unavailable' });
    });

    it('shows Claude everything, as before', async () => {
      const { client, call } = await connect(athlete);
      expect(
        (await client.listTools()).tools.map((tool) => tool.name),
      ).toContain('get_questionnaire_answers');
      expect(
        (await client.listPrompts()).prompts.map((prompt) => prompt.name),
      ).toContain('adapt_plan');
      expect(client.getInstructions()).toContain('Illness, injury or travel');

      const context = data<{
        injuries: { location: string; painScore: number }[];
        metrics: { type: string }[];
        periods: unknown[];
      }>(await call('get_athlete_context'));
      expect(context.injuries).toContainEqual(
        expect.objectContaining({ location: 'Left knee', painScore: 6 }),
      );
      expect(context.metrics.map((metric) => metric.type)).toContain(
        'HOOPER_INDEX',
      );
      expect(context.periods).toEqual([
        expect.objectContaining({
          name: 'Flu',
          kind: 'illness',
          description: 'Fever and aches',
        }),
      ]);
    });
  });

  it('records an injury by hand, closes it and deletes a wrong one', async () => {
    const { call } = await connect(athlete);

    const logged = data<{
      injuryId: number;
      location: string;
      painScore: number;
      status: string;
      reportedOn: string;
      context: string;
    }>(await call('log_injury', { location: 'Achilles left', pain: 4 }));

    expect(logged).toMatchObject({
      location: 'Achilles left',
      painScore: 4,
      status: 'STABLE',
      context: '',
      // The athlete's local day, as the other tools read dates
      reportedOn: toZonedDateKey(new Date(), 'Europe/Paris'),
    });
    expect(logged.injuryId).toEqual(expect.any(Number));
    // Pain out of 10 is stored on the 0-1 scale the extracted rows use
    const stored = await prisma.athleteInjury.findUniqueOrThrow({
      where: { athleteInjuryId: logged.injuryId },
    });
    expect(stored.painScore).toBe(0.4);
    expect(stored.sourceActivityId).toBeNull();

    // A second report is its own row: the log holds snapshots
    const again = data<{ injuryId: number; painScore: number }>(
      await call('log_injury', { location: 'Achilles left', pain: 6 }),
    );
    expect(again.injuryId).not.toBe(logged.injuryId);
    // The fixture already holds one injury, extracted from an activity: the
    // two new rows are the manual ones, without a source activity
    expect(
      await prisma.athleteInjury.count({
        where: { athleteId: DELETED_ATHLETE_ID, sourceActivityId: null },
      }),
    ).toBe(2);

    // The context read carries the id the write tools take
    const context = data<{
      injuries: { injuryId: number; painScore: number }[];
    }>(await call('get_athlete_context'));
    expect(context.injuries.map((injury) => injury.injuryId)).toContain(
      logged.injuryId,
    );

    // Closing it takes it out of the context, unless the history is asked for
    const closed = data<{ status: string; painScore: number }>(
      await call('update_injury', {
        injuryId: logged.injuryId,
        status: 'RESOLVED',
      }),
    );
    expect(closed).toMatchObject({ status: 'RESOLVED', painScore: 4 });

    const open = data<{ injuries: { injuryId: number }[] }>(
      await call('get_athlete_context'),
    );
    expect(open.injuries.map((injury) => injury.injuryId)).not.toContain(
      logged.injuryId,
    );
    const history = data<{ injuries: { injuryId: number; status: string }[] }>(
      await call('get_athlete_context', { includeResolved: true }),
    );
    expect(history.injuries).toContainEqual(
      expect.objectContaining({
        injuryId: logged.injuryId,
        status: 'RESOLVED',
      }),
    );

    data(await call('delete_injury', { injuryId: again.injuryId }));
    expect(
      await prisma.athleteInjury.findUnique({
        where: { athleteInjuryId: again.injuryId },
      }),
    ).toBeNull();
    expect(
      errorOf(await call('delete_injury', { injuryId: again.injuryId })),
    ).toMatch(/not found/);
  });

  it('refuses an injury of an athlete the user does not reach', async () => {
    const other = await prisma.athleteInjury.create({
      data: {
        athleteId: STRANGER_ATHLETE_ID,
        location: 'Knee',
        painScore: 0.3,
        context: '',
        status: 'STABLE',
      },
    });
    const { call } = await connect(athlete);
    expect(
      errorOf(await call('delete_injury', { injuryId: other.athleteInjuryId })),
    ).toMatch(/not found/);
    expect(
      errorOf(
        await call('log_injury', {
          athleteId: STRANGER_ATHLETE_ID,
          location: 'Knee',
          pain: 3,
        }),
      ),
    ).toMatch(/No access/);
  });

  it('lets a coach see their athletes, keep notes and write to them', async () => {
    await prisma.athleteInjury.create({
      data: {
        athleteId: COACH_ATHLETE_ID,
        location: 'Right knee',
        painScore: 0.5,
        context: 'Running',
        status: 'STABLE',
      },
    });
    const { call } = await connect({
      ...athlete,
      coachAthletes: [{ athleteId: COACH_ATHLETE_ID }, { athleteId: 2009 }],
    } as AuthUser);

    const overview = data<{
      athletes: { athleteId: number; alerts: string[] }[];
    }>(await call('get_athletes_overview'));
    expect(overview.athletes).toEqual([
      expect.objectContaining({
        athleteId: COACH_ATHLETE_ID,
        alerts: expect.arrayContaining([
          'pain reported: Right knee, 5/10',
          'no watch connected and no activity recorded yet',
        ]),
      }),
      // The fixture's demo athlete is coached like the others
      expect.objectContaining({ athleteId: 2009, name: 'Alex (demo)' }),
    ]);
    const chatgpt = await connect(athlete, undefined, 'chatgpt');
    expect(
      JSON.stringify(data(await chatgpt.call('get_athletes_overview'))),
    ).not.toMatch(/pain|knee/i);

    // Notes: private, on athletes the user reaches only
    const note = data<{ coachNoteId: number }>(
      await call('save_coach_note', {
        athleteId: COACH_ATHLETE_ID,
        title: 'Threshold',
        content: 'Prefers threshold on Tuesdays',
      }),
    );
    data(
      await call('save_coach_note', {
        coachNoteId: note.coachNoteId,
        pinned: true,
      }),
    );
    // Pinned first, before the fixture's own note
    const { notes } = data<{ notes: unknown[] }>(
      await call('get_coach_notes', { athleteId: COACH_ATHLETE_ID }),
    );
    expect(notes[0]).toMatchObject({
      title: 'Threshold',
      content: 'Prefers threshold on Tuesdays',
      pinned: true,
      athleteId: COACH_ATHLETE_ID,
    });
    expect(errorOf(await call('save_coach_note', { content: 'x' }))).toMatch(
      /title/,
    );
    expect(
      errorOf(
        await call('save_coach_note', {
          athleteId: STRANGER_ATHLETE_ID,
          title: 'Spy',
        }),
      ),
    ).toMatch(/No access/);

    // Messages: one conversation, kept; comments on a session
    data(
      await call('send_message', { athleteId: COACH_ATHLETE_ID, text: 'Hi' }),
    );
    data(
      await call('send_message', {
        athleteId: COACH_ATHLETE_ID,
        text: 'Bravo',
      }),
    );
    // Into the conversation the fixture already holds, not a new one
    const direct = await prisma.messageThread.findMany({
      where: { eventActivityId: null },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    });
    expect(direct).toHaveLength(1);
    expect(direct[0].messages.map((message) => message.content)).toEqual([
      'Nice run',
      'Thanks',
      'Hi',
      'Bravo',
    ]);
    const planned = data<{ items: { eventId: number }[] }>(
      await call('plan_sessions', {
        athleteId: COACH_ATHLETE_ID,
        sessions: [{ date: '2030-05-02', name: 'Easy run', sport: 'RUNNING' }],
      }),
    ).items[0];
    data(
      await call('send_message', {
        eventId: planned.eventId,
        text: 'Keep it easy',
      }),
    );
    const all = data<{
      messages: { text: string; fromYou: boolean; eventId?: number }[];
    }>(await call('get_messages', { athleteId: COACH_ATHLETE_ID }));
    expect(all.messages.map((message) => message.text)).toEqual([
      'Nice run',
      'Thanks',
      'Hi',
      'Bravo',
      'Keep it easy',
    ]);
    expect(all.messages[0].fromYou).toBe(false);
    expect(all.messages[4]).toMatchObject({
      fromYou: true,
      eventId: planned.eventId,
    });
    const comments = data<{ messages: unknown[] }>(
      await call('get_messages', { eventId: planned.eventId }),
    );
    expect(comments.messages).toHaveLength(1);

    expect(
      errorOf(
        await call('send_message', {
          athleteId: STRANGER_ATHLETE_ID,
          text: 'Hello',
        }),
      ),
    ).toMatch(/No access/);
    expect(errorOf(await call('send_message', { text: 'Coach?' }))).toMatch(
      /eventId/,
    );
  });

  it("lists the templates of the clubs its user coaches in, not others'", async () => {
    const template = async (name: string, clubId: number | null) =>
      prisma.eventTemplate.create({
        data: {
          user: { connect: { userId: COACH_USER_ID } },
          ...(clubId && { club: { connect: { clubId } } }),
          event: {
            create: {
              name,
              type: 'TRAINING',
              startDate: new Date('2030-01-01T12:00:00Z'),
              endDate: new Date('2030-01-01T13:00:00Z'),
              training: { create: { sport: 'RUNNING' } },
            },
          },
        },
      });
    const mine = await prisma.club.create({ data: { name: 'Mine' } });
    const other = await prisma.club.create({ data: { name: 'Other' } });
    await template('Club intervals', mine.clubId);
    await template('Other club', other.clubId);
    await template('Personal of the coach', null);
    const { call } = await connect({
      ...athlete,
      clubMemberships: [{ clubId: mine.clubId, role: 'ASSISTANT' }],
    } as AuthUser);
    const { templates } = data<{
      templates: { name: string; club?: string }[];
    }>(await call('list_workout_templates'));
    const names = templates.map((entry) => entry.name);
    expect(templates).toContainEqual(
      expect.objectContaining({ name: 'Club intervals', club: 'Mine' }),
    );
    expect(names).not.toContain('Other club');
    expect(names).not.toContain('Personal of the coach');
  });

  it('records an illness and lists the sessions to adapt', async () => {
    const { call } = await connect(athlete);
    await call('plan_sessions', {
      sessions: [
        { date: '2026-10-12', name: 'Before', sport: 'RUNNING' },
        { date: '2026-10-13', name: 'During', sport: 'RUNNING' },
        {
          date: '2026-10-15',
          time: '21:00',
          name: 'Last day',
          sport: 'RUNNING',
        },
        { date: '2026-10-16', name: 'After', sport: 'RUNNING' },
      ],
    });
    const period = data<{
      periodId: number;
      sessionsInside: { name: string }[];
    }>(
      await call('create_period', {
        kind: 'illness',
        startDate: '2026-10-13',
        endDate: '2026-10-15',
        description: 'Fever',
      }),
    );
    expect(period).toMatchObject({
      name: 'Illness',
      kind: 'illness',
      startDate: '2026-10-13',
      endDate: '2026-10-15',
    });
    expect(period.sessionsInside.map((session) => session.name)).toEqual([
      'During',
      'Last day',
    ]);
    const stored = await prisma.cycle.findUniqueOrThrow({
      where: { cycleId: period.periodId },
    });
    expect(stored.kind).toBe('ILLNESS');

    const shorter = data<{ endDate: string; sessionsInside: unknown[] }>(
      await call('update_period', {
        periodId: period.periodId,
        endDate: '2026-10-13',
      }),
    );
    expect(shorter).toMatchObject({
      endDate: '2026-10-13',
      sessionsInside: [{ name: 'During' }],
    });
  });

  it('says which sports a period leaves possible', async () => {
    const { call } = await connect(athlete);
    for (const [name, sport] of [
      ['Run', 'RUNNING'],
      ['Ride', 'CYCLING'],
    ] as const) {
      await prisma.event.create({
        data: {
          athleteId: DELETED_ATHLETE_ID,
          name,
          type: 'TRAINING',
          startDate: new Date('2026-10-14T10:00:00Z'),
          endDate: new Date('2026-10-14T11:00:00Z'),
          training: { create: { sport, description: '' } },
        },
      });
    }
    type Period = {
      periodId: number;
      allowedSports?: string[];
      sessionsInside: { name: string; sport: string; possible: boolean }[];
    };
    const trip = data<Period>(
      await call('create_period', {
        kind: 'travel',
        startDate: '2026-10-13',
        endDate: '2026-10-15',
        allowedSports: ['RUNNING'],
      }),
    );
    expect(trip.allowedSports).toEqual(['RUNNING']);
    expect(trip.sessionsInside).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Run', possible: true }),
        expect.objectContaining({ name: 'Ride', possible: false }),
      ]),
    );

    // Another change leaves them; a training block has none
    const update = async (change: Record<string, unknown>) =>
      data<Period>(
        await call('update_period', { periodId: trip.periodId, ...change }),
      );
    expect((await update({ name: 'Lisbon' })).allowedSports).toEqual([
      'RUNNING',
    ]);
    const block = await update({ kind: 'training' });
    expect(block.allowedSports).toBeUndefined();
    expect(block.sessionsInside.every(({ possible }) => possible)).toBe(true);
  });

  it('colours periods with the palette of the web app', async () => {
    const { call } = await connect(athlete);
    const block = data<{ periodId: number; color: string }>(
      await call('create_period', {
        kind: 'training',
        startDate: '2026-11-02',
        endDate: '2026-11-15',
        name: 'Half marathon block',
        color: 'orange',
      }),
    );
    expect(block.color).toBe('orange');
    const stored = async () =>
      (
        await prisma.cycle.findUniqueOrThrow({
          where: { cycleId: block.periodId },
        })
      ).color;
    expect(await stored()).toBe('#f97316');

    expect(
      data<{ color: string }>(
        await call('update_period', {
          periodId: block.periodId,
          color: 'teal',
        }),
      ).color,
    ).toBe('teal');
    expect(await stored()).toBe('#14b8a6');

    const taper = data<{ color: string }>(
      await call('create_period', {
        kind: 'training',
        startDate: '2026-11-16',
        endDate: '2026-11-29',
      }),
    );
    expect(taper.color).toBe('blue');
    // A colour set through the REST API outside the palette stays as hex
    await prisma.cycle.update({
      where: { cycleId: block.periodId },
      data: { color: '#123ABC' },
    });
    const calendar = data<{ periods: { name: string; color: string }[] }>(
      await call('get_calendar', { from: '2026-11-01', to: '2026-11-30' }),
    );
    expect(calendar.periods).toEqual([
      expect.objectContaining({
        name: 'Half marathon block',
        color: '#123abc',
      }),
      expect.objectContaining({ name: 'Training block', color: 'blue' }),
    ]);
    expect(
      errorOf(
        await call('update_period', {
          periodId: block.periodId,
          color: 'magenta',
        }),
      ),
    ).toContain('color');
  });

  it('reads the training paces with the running records', async () => {
    const year = new Date().getUTCFullYear();
    const best = (value: number, date: string) => ({
      type: 'SPEED' as const,
      distance: 5000,
      value,
      date: new Date(date),
      athleteId: DELETED_ATHLETE_ID,
      // The fixture's run
      eventActivityId: 3501,
    });
    const { call } = await connect(athlete);
    const paces = async (args: Record<string, unknown>) =>
      data<{ trainingPaces?: Record<string, unknown> }>(
        await call('get_records', args),
      ).trainingPaces;

    await prisma.record.deleteMany();
    await prisma.record.create({ data: best(1017, `${year - 2}-06-01`) });
    // No best in the last 12 months: the all-time one, even outside `since`
    expect(
      await paces({ sport: 'RUNNING', since: `${year}-01-01` }),
    ).toMatchObject({ effort: { seconds: 1017 } });

    // A season's best still counts after 1 January
    const recent = new Date(Date.now() - 300 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await prisma.record.create({ data: best(1197, `${recent}T12:00:00Z`) });
    expect(await paces({ sport: 'RUNNING' })).toMatchObject({
      vdot: 50,
      effort: { distanceKm: 5, seconds: 1197, date: recent },
    });
    expect(await paces({ sport: 'CYCLING' })).toBeUndefined();
  });

  it('records metrics on their day and refuses the future', async () => {
    // Fourteen hours ahead of UTC: a local midday is the day before in UTC
    await prisma.user.update({
      where: { userId: DELETED_USER_ID },
      data: { timeZone: 'Pacific/Kiritimati' },
    });
    const { call } = await connect(athlete);
    const saved = data(
      await call('log_metrics', {
        entries: [
          {
            type: 'HR_REST',
            value: 48,
            date: '2026-10-01',
            notes: 'After a rest day',
          },
        ],
      }),
    );
    expect(saved).toEqual({
      saved: [{ type: 'HR_REST', value: 48, unit: 'bpm', date: '2026-10-01' }],
    });
    const history = data<{ series: { values: unknown[] }[] }>(
      await call('get_metrics', {
        types: ['HR_REST'],
        from: '2026-09-01',
        to: '2026-10-05',
      }),
    );
    expect(history.series[0].values).toEqual([
      { date: '2026-10-01', value: 48, notes: 'After a rest day' },
    ]);
    expect(
      errorOf(
        await call('log_metrics', {
          entries: [{ type: 'WEIGHT', value: 70, date: '2999-01-01' }],
        }),
      ),
    ).toContain('in the future');
  });

  it("reads the questionnaires' answers its user may read", async () => {
    const span = { from: '2026-01-01', to: '2026-01-31' };
    // The athlete reads what they answered to their coach
    const own = data<{ questionnaires: unknown[] }>(
      await (
        await connect(athlete, ['read'])
      ).call('get_questionnaire_answers', span),
    );
    expect(own.questionnaires).toEqual([
      {
        eventId: 3006,
        questionnaire: 'Hooper',
        date: '2026-01-08',
        status: 'answered',
        answers: [{ question: 'Fatigue', answer: '4 on 1-7' }],
      },
    ]);

    // As a coach, the answers to the questionnaires they wrote
    const coached = data<{ questionnaires: unknown[] }>(
      await (
        await connect(athlete, ['read'])
      ).call('get_questionnaire_answers', {
        ...span,
        athleteId: COACH_ATHLETE_ID,
      }),
    );
    expect(coached.questionnaires).toEqual([
      expect.objectContaining({
        eventId: 3007,
        status: 'answered',
        answers: [{ question: 'How was the week?', answer: 'Good week' }],
      }),
      expect.objectContaining({ eventId: 3008, status: 'missed', answers: [] }),
    ]);

    // A coach link the database no longer holds reads nothing
    const former = {
      userId: STRANGER_USER_ID,
      email: 'stranger@example.com',
      athlete: { athleteId: STRANGER_ATHLETE_ID },
      coachAthletes: [{ athleteId: DELETED_ATHLETE_ID }],
    } as AuthUser;
    const none = data<{ questionnaires: unknown[] }>(
      await (
        await connect(former, ['read'])
      ).call('get_questionnaire_answers', {
        ...span,
        athleteId: DELETED_ATHLETE_ID,
      }),
    );
    expect(none.questionnaires).toEqual([]);
  });

  it('gives the context an agent plans from', async () => {
    const { call } = await connect(athlete);
    const context = data<Record<string, unknown>>(
      await call('get_athlete_context'),
    );
    expect(context).toMatchObject({
      athlete: {
        athleteId: DELETED_ATHLETE_ID,
        timeZone: 'Europe/Paris',
        isYou: true,
      },
      access: { scopes: ['read', 'write'], canWrite: true },
      zones: [
        {
          zoneId: 2201,
          type: 'HEARTRATE',
          unit: 'bpm',
          ranges: [{ min: 100, max: 130 }],
        },
      ],
      metrics: [{ type: 'WEIGHT', value: 70, unit: 'kg' }],
      injuries: [{ location: 'knee', status: 'STABLE' }],
      devices: ['GARMIN'],
    });
  });

  it('rejects malformed input with a message the agent can act on', async () => {
    const { call } = await connect(athlete);
    expect(
      errorOf(
        await call('get_calendar', { from: '2026-10-01', to: '2027-06-01' }),
      ),
    ).toContain('At most 92 days');
    expect(
      errorOf(
        await call('plan_sessions', {
          sessions: [
            {
              date: '2026-10-01',
              name: 'x',
              sport: 'RUNNING',
              workoutSteps: [
                { kind: 'work', targets: [{ type: 'pace', min: '4.30' }] },
              ],
            },
          ],
        }),
      ),
    ).toContain('m:ss');
  });

  describe('training volume', () => {
    async function ride(
      startDate: string,
      extra: {
        sport?: 'RUNNING';
        equipmentId?: number;
        movingTime?: number;
      } = {},
    ) {
      const start = new Date(startDate);
      await prisma.event.create({
        data: {
          ...activityData(`Ride ${startDate}`, `volume-${startDate}`),
          startDate: start,
          endDate: new Date(start.getTime() + 3600_000),
          activity: {
            create: {
              ...activityData('', `volume-${startDate}`).activity.create,
              ...extra,
            },
          },
        },
      });
    }

    it('keeps the weekly breakdown by sport by default', async () => {
      const { call } = await connect(athlete);
      await ride('2026-03-03T07:00:00Z');
      await ride('2026-03-04T07:00:00Z', {
        sport: 'RUNNING',
        movingTime: 7200,
      });

      expect(
        data(
          await call('get_training_volume', {
            from: '2026-03-02',
            to: '2026-03-15',
          }),
        ),
      ).toEqual({
        athleteId: DELETED_ATHLETE_ID,
        weeks: [
          {
            weekStart: '2026-03-02',
            hours: 3,
            activities: 2,
            bySport: [
              {
                sport: 'RUNNING',
                activities: 1,
                hours: 2,
                km: 30,
                elevationGainM: 250,
              },
              {
                sport: 'CYCLING',
                activities: 1,
                hours: 1,
                km: 30,
                elevationGainM: 250,
              },
            ],
          },
          { weekStart: '2026-03-09', hours: 0, activities: 0, bySport: [] },
        ],
      });
    });

    it('totals months by sport on the local calendar', async () => {
      const { call } = await connect(athlete);
      // 00:30 on March 1st in Paris
      await ride('2026-02-28T23:30:00Z');
      await ride('2026-03-10T07:00:00Z', { sport: 'RUNNING' });

      const { months } = data<{ months: Record<string, unknown>[] }>(
        await call('get_training_volume', {
          from: '2026-01-15',
          to: '2026-03-31',
          period: 'month',
        }),
      );
      expect(
        months.map(({ month, activities }) => [month, activities]),
      ).toEqual([
        ['2026-01', 0],
        ['2026-02', 0],
        ['2026-03', 2],
      ]);
      expect(months[0]).toMatchObject({ from: '2026-01-15', to: '2026-01-31' });
      expect(months[1]).not.toHaveProperty('from');
      expect(months[2].bySport).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ sport: 'CYCLING', activities: 1 }),
          expect.objectContaining({ sport: 'RUNNING', activities: 1 }),
        ]),
      );
    });

    it('totals years without a breakdown', async () => {
      const { call } = await connect(athlete);
      // New Year's Day in Paris
      await ride('2022-12-31T23:30:00Z');
      await ride('2024-06-01T07:00:00Z');
      await ride('2024-07-01T07:00:00Z');

      expect(
        data(
          await call('get_training_volume', {
            from: '2022-01-01',
            to: '2024-12-31',
            period: 'year',
            groupBy: 'none',
          }),
        ),
      ).toEqual({
        athleteId: DELETED_ATHLETE_ID,
        years: [
          { year: '2022', hours: 0, activities: 0, km: 0, elevationGainM: 0 },
          {
            year: '2023',
            hours: 1,
            activities: 1,
            km: 30,
            elevationGainM: 250,
          },
          {
            year: '2024',
            hours: 2,
            activities: 2,
            km: 60,
            elevationGainM: 500,
          },
        ],
      });
    });

    it('groups by gear with its name, and gear-less activities apart', async () => {
      const { call } = await connect(athlete);
      const bike = await prisma.equipment.create({
        data: {
          name: 'Road bike',
          type: 'BIKE',
          athleteId: DELETED_ATHLETE_ID,
        },
      });
      await ride('2026-03-03T07:00:00Z', { equipmentId: bike.equipmentId });
      await ride('2026-03-05T07:00:00Z', { equipmentId: bike.equipmentId });
      await ride('2026-03-06T07:00:00Z', { sport: 'RUNNING' });

      const { months } = data<{ months: Record<string, unknown>[] }>(
        await call('get_training_volume', {
          from: '2026-03-01',
          to: '2026-03-31',
          period: 'month',
          groupBy: 'equipment',
        }),
      );
      expect(months).toEqual([
        {
          month: '2026-03',
          hours: 3,
          activities: 3,
          byEquipment: [
            {
              equipmentId: bike.equipmentId,
              name: 'Road bike',
              activities: 2,
              hours: 2,
              km: 60,
              elevationGainM: 500,
            },
            {
              equipmentId: null,
              name: 'No equipment',
              activities: 1,
              hours: 1,
              km: 30,
              elevationGainM: 250,
            },
          ],
        },
      ]);
    });

    it('caps the range by period', async () => {
      const { call } = await connect(athlete);
      expect(
        errorOf(
          await call('get_training_volume', {
            from: '2025-01-01',
            to: '2026-01-02',
          }),
        ),
      ).toContain('At most 366 days');
      expect(
        errorOf(
          await call('get_training_volume', {
            from: '2021-01-01',
            to: '2026-01-01',
            period: 'month',
          }),
        ),
      ).toContain('By month, at most 5 years');
      expect(
        errorOf(
          await call('get_training_volume', {
            from: '2006-01-01',
            to: '2026-01-01',
            period: 'year',
          }),
        ),
      ).toContain('By year, at most 20 years');
    });
  });

  describe('training zone sets', () => {
    type ZoneSet = {
      sports: string[];
      zones: {
        zoneId: number;
        name: string;
        min: number | string;
        max: number | string;
      }[];
      trimmed: { zoneIds: number[]; sports: string[] }[];
      removed: { zoneCount: number; sports: string[] }[];
    };
    const ladder = (count: number, from: number, step: number) =>
      Array.from({ length: count }, (_, i) => ({
        min: from + i * step,
        max: from + (i + 1) * step,
      }));
    const rowsOf = (type: 'HEARTRATE' | 'POWER' | 'PACE') =>
      prisma.trainingZone.findMany({
        where: { athleteId: DELETED_ATHLETE_ID, type },
        include: { values: true },
        orderBy: { index: 'asc' },
      });

    it('applies separate run and bike thresholds concurrently', async () => {
      const { call } = await connect(athlete);
      const apply = (sport: string, threshold: number) =>
        call('apply_zone_model', {
          sport,
          metric: 'HR_THRESHOLD',
          threshold,
          model: 'friel',
        });
      const [run, bike] = await Promise.all([
        apply('RUNNING', 172),
        apply('CYCLING', 165),
      ]);
      expect(data<ZoneSet>(run).zones[1].min).toBe(146);
      expect(data<ZoneSet>(bike).zones[1].min).toBe(134);
      expect(data<ZoneSet>(run).zones[4]).toMatchObject({
        name: 'Zone 5a',
        min: 172,
      });
      const rows = await rowsOf('HEARTRATE');
      expect(
        rows.filter((row) => row.values[0].sports.includes('RUNNING')),
      ).toHaveLength(7);
      expect(
        rows.filter((row) => row.values[0].sports.includes('CYCLING')),
      ).toHaveLength(7);
    });

    it('uses logged FTP and threshold speed, with a five-zone option', async () => {
      const { call } = await connect(athlete);
      data(
        await call('log_metrics', {
          entries: [
            { type: 'FTP_CYCLING', value: 285 },
            { type: 'PACE_THRESHOLD', value: 3600 / 245 },
          ],
        }),
      );
      const power = {
        sport: 'CYCLING',
        metric: 'FTP_CYCLING',
        model: 'coggan',
      };
      const result = data<ZoneSet>(await call('apply_zone_model', power));
      expect(result.zones).toHaveLength(7);
      expect(result.zones[1].min).toBe(160);
      expect(
        data<ZoneSet>(
          await call('apply_zone_model', { ...power, merged: true }),
        ).zones,
      ).toHaveLength(5);
      const pace = data<ZoneSet>(
        await call('apply_zone_model', {
          sport: 'RUNNING',
          metric: 'PACE_THRESHOLD',
        }),
      );
      expect(pace.zones[0].min).toBe('5:16');
    });

    it('supports max HR, VMA and running power and rejects incompatible models', async () => {
      const { call } = await connect(athlete);
      const apply = (metric: string, threshold: number, model?: string) =>
        call('apply_zone_model', {
          sport: 'RUNNING',
          metric,
          threshold,
          model,
        });
      expect(data<ZoneSet>(await apply('HR_MAX', 200)).zones[5]).toMatchObject({
        name: 'Zone 6',
        min: 180,
        max: 200,
      });
      expect(data<ZoneSet>(await apply('VMA', 15)).zones[4].max).toBe('4:00');
      expect(
        data<ZoneSet>(await apply('FTP_RUNNING', 300, 'vance')).zones,
      ).toHaveLength(7);
      expect(errorOf(await apply('FTP_RUNNING', 300, 'coggan'))).toContain(
        'model',
      );
      expect(errorOf(await apply('FTP_CYCLING', 300))).toContain('sport');
      expect(await rowsOf('POWER')).toHaveLength(7);
    });

    /** A session tomorrow whose one step targets `zoneId` */
    const sessionOn = (
      zoneId: number,
      {
        sport = 'RUNNING',
        name = 'Tempo',
        done = false,
        startDate = new Date(Date.now() + 86_400_000),
      } = {},
    ) =>
      prisma.event.create({
        data: {
          name,
          type: 'TRAINING',
          startDate,
          endDate: new Date(startDate.getTime() + 3_600_000),
          athleteId: DELETED_ATHLETE_ID,
          training: {
            create: {
              sport: sport as 'RUNNING',
              ...(done && { doneAt: new Date() }),
              workout: {
                create: {
                  steps: {
                    create: [
                      {
                        orderIndex: 0,
                        stepType: 'STEADY',
                        durationType: 'TIME',
                        durationValue: 600,
                        targets: {
                          create: [
                            {
                              targetType: 'ZONE',
                              targetValue: zoneId,
                              zoneReference: { type: 'HEARTRATE', name: 'Z' },
                            },
                          ],
                        },
                      },
                    ],
                  },
                },
              },
            },
          },
        },
      });
    const targetOf = async (eventId: number) =>
      prisma.workoutStepTarget.findFirstOrThrow({
        where: { step: { workout: { eventTraining: { eventId } } } },
      });

    it('refuses to remove zones planned sessions target, unless forced', async () => {
      const { call } = await connect(athlete);
      const running = (count: number, force?: boolean) =>
        call('set_training_zones', {
          type: 'HEARTRATE',
          sports: ['RUNNING'],
          zones: ladder(count, 120, 10),
          ...(force && { force }),
        });
      const { zones } = data<ZoneSet>(await running(5));
      const tempo = await sessionOn(zones[4].zoneId);
      // Earlier today in Paris, not done yet: still to do
      const parisToday = startOfZonedDay(
        toZonedDateKey(new Date(), 'Europe/Paris'),
        'Europe/Paris',
      );
      const morning = await sessionOn(zones[3].zoneId, {
        name: 'Morning',
        startDate: new Date(
          Math.max(parisToday.getTime(), Date.now() - 3_600_000),
        ),
      });
      // Done sessions are history: they keep whatever they targeted
      await sessionOn(zones[3].zoneId, { name: 'Yesterday', done: true });

      const refusal = errorOf(await running(3));
      expect(refusal).toContain(`${tempo.eventId} "Tempo"`);
      expect(refusal).toContain(`${morning.eventId} "Morning"`);
      expect(refusal).toContain('force');
      expect(refusal).not.toContain('Yesterday');
      expect(
        (await rowsOf('HEARTRATE')).filter((row) =>
          row.values.some((value) => value.sports.join() === 'RUNNING'),
        ),
      ).toHaveLength(5);

      const forced = data<ZoneSet & { sessionsWithoutZone: unknown[] }>(
        await running(3, true),
      );
      expect(forced.zones.map((zone) => zone.zoneId)).toEqual(
        zones.slice(0, 3).map((zone) => zone.zoneId),
      );
      expect(forced.sessionsWithoutZone).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ eventId: tempo.eventId, name: 'Tempo' }),
          expect.objectContaining({ eventId: morning.eventId }),
        ]),
      );
    });

    it('moves the sessions of a sport to its new zones by rank', async () => {
      const { call } = await connect(athlete);
      const run = await sessionOn(2201);
      const ride = await sessionOn(2201, { sport: 'CYCLING' });

      const result = data<ZoneSet & { retargetedSessions: number }>(
        await call('set_training_zones', {
          type: 'HEARTRATE',
          sports: ['RUNNING'],
          zones: ladder(5, 120, 10),
        }),
      );

      expect(result.retargetedSessions).toBe(1);
      expect(await targetOf(run.eventId)).toMatchObject({
        targetValue: result.zones[0].zoneId,
        zoneReference: { type: 'HEARTRATE', name: 'Zone 1' },
      });
      expect(await targetOf(ride.eventId)).toMatchObject({ targetValue: 2201 });
    });

    it('preserves independent ranges sharing a row with the replaced sport', async () => {
      const { call } = await connect(athlete);
      await prisma.trainingZoneValue.updateMany({
        where: { trainingZoneId: 2201 },
        data: { sports: ['RUNNING'] },
      });
      const cycling = await prisma.trainingZoneValue.create({
        data: { trainingZoneId: 2201, sports: ['CYCLING'], min: 90, max: 125 },
      });
      data(
        await call('set_training_zones', {
          type: 'HEARTRATE',
          sports: ['RUNNING'],
          zones: ladder(5, 120, 10),
        }),
      );
      const rows = await rowsOf('HEARTRATE');
      expect(rows.find((row) => row.trainingZoneId === 2201)?.values).toEqual([
        cycling,
      ]);
      expect(rows).toHaveLength(6);
    });

    it('takes running out of an all-sports set and leaves the rest of it to the other sports', async () => {
      const { call } = await connect(athlete);
      const result = data<ZoneSet>(
        await call('set_training_zones', {
          type: 'HEARTRATE',
          sports: ['RUNNING'],
          zones: ladder(5, 120, 10),
        }),
      );

      expect(result.zones.map((zone) => zone.name)).toEqual([
        'Zone 1',
        'Zone 2',
        'Zone 3',
        'Zone 4',
        'Zone 5',
      ]);
      expect(result.trimmed).toEqual([
        {
          zoneIds: [2201],
          sports: expect.not.arrayContaining(['RUNNING']),
        },
      ]);
      const fixtureZone = await prisma.trainingZoneValue.findFirstOrThrow({
        where: { trainingZoneId: 2201 },
      });
      expect(fixtureZone).toMatchObject({ min: 100, max: 130 });
      expect(fixtureZone.sports).toContain('CYCLING');
      expect(fixtureZone.sports).not.toContain('RUNNING');
    });

    it('replaces running HR with 7 zones and leaves the cycling set as it was', async () => {
      const { call } = await connect(athlete);
      data(
        await call('set_training_zones', {
          type: 'HEARTRATE',
          sports: ['CYCLING'],
          zones: ladder(5, 110, 10),
        }),
      );
      data(
        await call('set_training_zones', {
          type: 'HEARTRATE',
          sports: ['RUNNING'],
          zones: ladder(5, 120, 10),
        }),
      );
      const cyclingBefore = (await rowsOf('HEARTRATE')).filter((zone) =>
        zone.values[0].sports.includes('CYCLING'),
      );

      const result = data<ZoneSet>(
        await call('set_training_zones', {
          type: 'HEARTRATE',
          sports: ['RUNNING'],
          zones: ladder(7, 120, 8).map((zone, i) => ({
            ...zone,
            name: `Z${i + 1}`,
          })),
        }),
      );

      expect(result.zones).toHaveLength(7);
      expect(result.zones[6]).toMatchObject({ name: 'Z7', min: 168, max: 176 });
      expect(result.trimmed).toEqual([]);
      const rows = await rowsOf('HEARTRATE');
      expect(
        rows.filter((zone) => zone.values[0].sports.includes('CYCLING')),
      ).toEqual(cyclingBefore);
      // Each set stays contiguous in the type's order
      expect(rows.map((zone) => zone.index)).toEqual(
        rows.map((_, index) => index),
      );

      const context = data<{
        zones: { type: string; ranges: { sports?: string[] }[] }[];
      }>(await call('get_athlete_context'));
      const heartRate = context.zones.filter(
        (zone) => zone.type === 'HEARTRATE',
      );
      expect(heartRate.every((zone) => zone.ranges[0].sports?.length)).toBe(
        true,
      );
    });

    it('switches cycling power to 7 zones without touching running power', async () => {
      const { call } = await connect(athlete);
      data(
        await call('set_training_zones', {
          type: 'POWER',
          sports: ['RUNNING'],
          zones: ladder(5, 150, 40),
        }),
      );
      const cycling = data<ZoneSet>(
        await call('set_training_zones', {
          type: 'POWER',
          sports: ['CYCLING', 'VIRTUAL_RIDE'],
          zones: ladder(6, 100, 40),
        }),
      );
      const runningRows = (await rowsOf('POWER')).filter((zone) =>
        zone.values[0].sports.includes('RUNNING'),
      );

      const result = data<ZoneSet>(
        await call('set_training_zones', {
          type: 'POWER',
          sports: ['VIRTUAL_RIDE', 'CYCLING'],
          zones: ladder(7, 100, 35),
        }),
      );

      expect(result.zones.slice(0, 6).map((zone) => zone.zoneId)).toEqual(
        cycling.zones.map((zone) => zone.zoneId),
      );
      expect(result.zones).toHaveLength(7);
      expect(
        (await rowsOf('POWER')).filter((zone) =>
          zone.values[0].sports.includes('RUNNING'),
        ),
      ).toEqual(runningRows);
    });

    it('takes paces as m:ss per km, slowest first', async () => {
      const { call } = await connect(athlete);
      const result = data<ZoneSet>(
        await call('set_training_zones', {
          type: 'PACE',
          sports: ['RUNNING'],
          zones: [
            { min: '5:15', max: '6:00' },
            { min: '4:30', max: '5:15' },
            { min: '4:00', max: '4:30' },
          ],
        }),
      );

      expect(result.zones.map(({ min, max }) => [min, max])).toEqual([
        ['5:15', '6:00'],
        ['4:30', '5:15'],
        ['4:00', '4:30'],
      ]);
      const rows = await rowsOf('PACE');
      expect(rows[0].values[0]).toMatchObject({ min: 5.25, max: 6 });

      expect(
        errorOf(
          await call('set_training_zones', {
            type: 'PACE',
            sports: ['RUNNING'],
            zones: [{ min: 6, max: 5 }],
          }),
        ),
      ).toContain('m:ss');
      expect(
        errorOf(
          await call('set_training_zones', {
            type: 'PACE',
            sports: ['RUNNING'],
            zones: [
              { min: '4:00', max: '4:30' },
              { min: '5:15', max: '6:00' },
            ],
          }),
        ),
      ).toContain('slowest');
    });
  });

  describe('an athlete who has not allowed their coach AI assistants', () => {
    /** In everything the withheld athlete owns or wrote, and nowhere else */
    const MARKER = 'WITHHELD';
    const MARKER_VALUE = 4242.42;
    const leaks = (result: ToolResult) =>
      /WITHHELD|4242/.test(JSON.stringify(result));
    const REASON =
      "Ath Lete has not allowed their coach's AI assistant to read their data. They can allow it in their OpenAthlete settings; you can ask them from the app.";

    const TRAINING_ID = 3001;
    let activityId: number;
    let injuryId: number;
    let noteId: number;
    let exerciseRef: string;

    /** The coach's principal, as a request with their token gets it */
    async function principalOfCoach(
      client: McpClientCategory = 'claude',
    ): Promise<McpPrincipal> {
      const auth = new McpAuthService(prisma);
      const { token } = await auth.createPersonalToken(
        { userId: COACH_USER_ID } as AuthUser,
        { name: 'Agent', scopes: ['read', 'write'], expiresInDays: null },
      );
      const principal = await auth.authenticate(token);
      if (!principal) throw new Error('The token was refused');
      return { ...principal, client };
    }

    const withoutProfile = (principal: McpPrincipal): McpPrincipal => ({
      ...principal,
      user: { ...principal.user, athlete: null },
    });

    const allow = (athleteId: number) =>
      prisma.mcpCoachAccess.create({
        data: { athleteId, coachUserId: COACH_USER_ID },
      });

    async function say(userIds: number[], senderId: number, content: string) {
      await prisma.messageThread.create({
        data: {
          title: content,
          participants: { create: userIds.map((userId) => ({ userId })) },
          messages: { create: { senderId, content } },
        },
      });
    }

    beforeEach(async () => {
      // The fixture's athletes allow each other: here this one has not
      await prisma.mcpCoachAccess.deleteMany();
      // Nor do they coach their coach, who would see what a coach shares
      await prisma.coachAthlete.deleteMany({
        where: { userId: DELETED_USER_ID },
      });
      const mine = { athleteId: DELETED_ATHLETE_ID };
      await prisma.event.updateMany({ where: mine, data: { name: MARKER } });
      await prisma.cycle.updateMany({ where: mine, data: { name: MARKER } });
      await prisma.trainingPlan.updateMany({
        where: mine,
        data: { name: MARKER },
      });
      await prisma.trainingZone.updateMany({
        where: mine,
        data: { name: MARKER },
      });
      await prisma.equipment.updateMany({
        where: mine,
        data: { name: MARKER },
      });
      await prisma.athleteInjury.updateMany({
        where: mine,
        data: { location: MARKER, context: MARKER },
      });
      await prisma.athleteMetric.updateMany({
        where: mine,
        data: { value: MARKER_VALUE },
      });
      await prisma.customMetricValue.updateMany({
        where: mine,
        data: { value: MARKER_VALUE },
      });
      injuryId = (await prisma.athleteInjury.findFirstOrThrow({ where: mine }))
        .athleteInjuryId;
      activityId = (
        await prisma.event.create({
          data: activityData(MARKER, 'withheld-activity'),
        })
      ).eventId;
      noteId = (
        await prisma.coachNote.create({
          data: {
            coachUserId: COACH_USER_ID,
            athleteId: DELETED_ATHLETE_ID,
            title: MARKER,
            content: MARKER,
          },
        })
      ).coachNoteId;
      const exercise = await prisma.customExercise.create({
        data: { userId: DELETED_USER_ID, name: MARKER },
      });
      exerciseRef = `u:${exercise.customExerciseId}`;

      // A second athlete of the coach, who allowed it
      await prisma.coachAthlete.create({
        data: { userId: COACH_USER_ID, athleteId: STRANGER_ATHLETE_ID },
      });
      await allow(STRANGER_ATHLETE_ID);

      await prisma.message.updateMany({
        where: { senderId: DELETED_USER_ID },
        data: { content: MARKER },
      });
      const trio = [COACH_USER_ID, DELETED_USER_ID, STRANGER_USER_ID];
      await say([COACH_USER_ID, DELETED_USER_ID], DELETED_USER_ID, MARKER);
      await say(trio, DELETED_USER_ID, MARKER);
      await say([COACH_USER_ID, STRANGER_USER_ID], STRANGER_USER_ID, 'Hello');
    });

    /**
     * Every tool, aimed at the withheld athlete in every way it takes. Those
     * in `refused` must fail; those in `open` may answer, without their data.
     */
    function cases(): Record<
      string,
      {
        refused?: Record<string, unknown>[];
        open?: Record<string, unknown>[];
      }
    > {
      const athleteId = DELETED_ATHLETE_ID;
      const range = { from: '2026-11-20', to: '2026-12-10' };
      const january = { from: '2026-01-01', to: '2026-01-31' };
      const ofAthlete = (args: Record<string, unknown> = {}) => ({
        refused: [{ athleteId, ...args }],
        open: [args],
      });
      return {
        // Reading
        get_athlete_context: ofAthlete(),
        list_athletes: { open: [{}] },
        get_calendar: {
          refused: [
            { athleteId, ...range },
            { athleteId, ...january },
          ],
          open: [range, january],
        },
        get_session: { refused: [{ eventId: TRAINING_ID }] },
        get_activity: { refused: [{ eventId: activityId }] },
        get_activity_file: { refused: [{ eventId: activityId }] },
        get_activity_streams: { refused: [{ eventId: activityId }] },
        get_activities: ofAthlete(range),
        list_workout_templates: { open: [{}, { search: MARKER }] },
        get_training_load: ofAthlete(),
        get_training_volume: ofAthlete({ ...range, groupBy: 'equipment' }),
        get_metrics: ofAthlete({ types: ['WEIGHT'], ...january }),
        get_capacities: ofAthlete({ sport: 'RUNNING' }),
        get_records: ofAthlete({ sport: 'RUNNING' }),
        get_custom_metrics: ofAthlete(january),
        get_questionnaire_answers: ofAthlete(january),
        list_exercises: { open: [{}, { query: MARKER }] },
        get_exercise: { refused: [{ exerciseRef }] },
        list_equipment: { open: [{}] },
        get_athletes_overview: { open: [{}] },
        get_coach_notes: ofAthlete(),
        get_messages: {
          refused: [
            { athleteId },
            { eventId: TRAINING_ID },
            { eventId: activityId },
          ],
          open: [{}, { athleteId: STRANGER_ATHLETE_ID }],
        },
        list_plans: ofAthlete(),
        // Writing
        delete_activity: { refused: [{ eventIds: [activityId] }] },
        update_activity: { refused: [{ eventId: activityId, name: 'X' }] },
        // Answers activity by activity: that nothing changed is checked below
        set_activity_equipment: {
          open: [{ eventIds: [activityId], equipmentId: null }],
        },
        create_equipment: {
          open: [{ name: 'Bike', type: 'BIKE', sports: ['CYCLING'] }],
        },
        update_equipment: { refused: [{ equipmentId: 2101, name: 'X' }] },
        create_period: {
          refused: [
            {
              athleteId,
              kind: 'training',
              startDate: '2026-01-01',
              endDate: '2026-01-31',
            },
          ],
        },
        update_period: { refused: [{ periodId: 3902, name: 'X' }] },
        delete_period: { refused: [{ periodId: 3902 }] },
        log_metrics: {
          refused: [{ athleteId, entries: [{ type: 'WEIGHT', value: 60 }] }],
        },
        update_training_zone: {
          refused: [{ zoneId: 2201, min: 100, max: 120 }],
        },
        apply_zone_model: {
          refused: [
            {
              athleteId,
              sport: 'CYCLING',
              metric: 'FTP_CYCLING',
              threshold: 250,
            },
          ],
        },
        set_training_zones: {
          refused: [
            {
              athleteId,
              type: 'HEARTRATE',
              sports: ['RUNNING'],
              zones: [{ min: 100, max: 120 }],
            },
          ],
        },
        log_injury: { refused: [{ athleteId, location: 'knee', pain: 3 }] },
        update_injury: { refused: [{ injuryId, pain: 1 }] },
        delete_injury: { refused: [{ injuryId }] },
        plan_sessions: {
          refused: [
            {
              athleteId,
              sessions: [
                {
                  kind: 'training',
                  name: 'Run',
                  date: '2027-03-01',
                  sport: 'RUNNING',
                },
              ],
            },
          ],
        },
        update_session: { refused: [{ eventId: TRAINING_ID, name: 'X' }] },
        move_sessions: { refused: [{ eventIds: [TRAINING_ID], days: 1 }] },
        copy_sessions: { refused: [{ eventIds: [TRAINING_ID], days: 1 }] },
        copy_sessions_to_athletes: {
          refused: [
            {
              eventIds: [TRAINING_ID],
              athleteIds: [STRANGER_ATHLETE_ID],
              date: '2027-03-01',
            },
            {
              eventIds: [TRAINING_ID],
              athleteIds: [athleteId],
              date: '2027-03-01',
            },
          ],
        },
        repeat_session: {
          refused: [{ eventId: TRAINING_ID, until: '2026-02-01' }],
        },
        delete_sessions: { refused: [{ eventIds: [TRAINING_ID] }] },
        link_activity: { refused: [{ sessionId: TRAINING_ID, activityId }] },
        unlink_activity: { refused: [{ sessionId: TRAINING_ID }] },
        save_coach_note: {
          refused: [
            { athleteId, title: 'X' },
            { coachNoteId: noteId, pinned: true },
          ],
          open: [{ title: 'General' }],
        },
        send_message: {
          refused: [
            { athleteId, text: 'Hi' },
            { eventId: TRAINING_ID, text: 'Hi' },
          ],
        },
        apply_plan: {
          refused: [{ athleteId, templateId: 3900, date: '2027-03-01' }],
        },
        shift_plan: { refused: [{ trainingPlanId: 3901, days: 1 }] },
        remove_plan: { refused: [{ trainingPlanId: 3901 }] },
      };
    }

    /** What a tool could change about the withheld athlete */
    async function stateOfAthlete() {
      const where = { athleteId: DELETED_ATHLETE_ID };
      return JSON.stringify([
        await prisma.event.findMany({
          where,
          include: { activity: true, training: true },
          orderBy: { eventId: 'asc' },
        }),
        await prisma.cycle.findMany({ where, orderBy: { cycleId: 'asc' } }),
        await prisma.trainingPlan.findMany({ where }),
        await prisma.trainingZone.findMany({
          where,
          include: { values: true },
        }),
        await prisma.athleteInjury.findMany({ where }),
        await prisma.athleteMetric.findMany({ where }),
        await prisma.equipment.findMany({ where }),
        await prisma.coachNote.findMany({ where }),
        await prisma.message.count({
          where: {
            thread: { participants: { some: { userId: DELETED_USER_ID } } },
          },
        }),
      ]);
    }

    // A tool without a case fails here: add one to `cases` for each new tool
    it('has a case for every tool', async () => {
      const names = new Set<string>();
      for (const category of ['claude', 'chatgpt'] as const) {
        const { client } = await connectAs(await principalOfCoach(category));
        for (const tool of (await client.listTools()).tools) {
          names.add(tool.name);
        }
      }
      expect(Object.keys(cases()).sort()).toEqual([...names].sort());
    });

    it.each([
      ['claude', 'with'],
      ['claude', 'without'],
      ['chatgpt', 'with'],
      ['chatgpt', 'without'],
    ] as const)(
      'gives none of their data and changes nothing, for %s and a coach %s an athlete profile',
      async (category, profile) => {
        const principal = await principalOfCoach(category);
        const { client, call } = await connectAs(
          profile === 'with' ? principal : withoutProfile(principal),
        );
        const registered = new Set(
          (await client.listTools()).tools.map((tool) => tool.name),
        );
        const before = await stateOfAthlete();

        const problems: string[] = [];
        for (const [name, { refused = [], open = [] }] of Object.entries(
          cases(),
        )) {
          if (!registered.has(name)) continue;
          for (const args of [...refused, ...open]) {
            const result = await call(name, args);
            const text = `${name} ${JSON.stringify(args)}`;
            if (leaks(result)) problems.push(`${text} leaks`);
            if (refused.includes(args) && !result.isError) {
              problems.push(`${text} is not refused`);
            }
            // A malformed case would be refused whoever it is about
            if (/validation error|Internal error/.test(result.content[0].text))
              problems.push(`${text}: ${result.content[0].text}`);
          }
        }
        expect(problems).toEqual([]);
        expect(await stateOfAthlete()).toEqual(before);
      },
    );

    // Without this, the test above would pass on data nobody can see
    it('gives the same data once they allow it', async () => {
      await allow(DELETED_ATHLETE_ID);
      const { call } = await connectAs(await principalOfCoach());
      const all = cases();
      for (const name of [
        'get_athlete_context',
        'get_calendar',
        'get_session',
        'get_activity',
        'get_metrics',
        'get_custom_metrics',
        'list_exercises',
        'get_exercise',
        'get_athletes_overview',
        'get_coach_notes',
        'get_messages',
        'list_plans',
      ]) {
        const { refused = [], open = [] } = all[name];
        const results: boolean[] = [];
        for (const args of [...refused, ...open]) {
          results.push(leaks(await call(name, args)));
        }
        expect({ name, seen: results.includes(true) }).toEqual({
          name,
          seen: true,
        });
      }
      // Asking for one's own messages matches the threads with athletes too
      expect(leaks(await call('get_messages'))).toBe(true);
    });

    it('is named by list_athletes, with the reason, and by every refusal', async () => {
      const { call } = await connectAs(await principalOfCoach());
      const { athletes } = data<{ athletes: { athleteId: number }[] }>(
        await call('list_athletes'),
      );
      expect(
        athletes.find((entry) => entry.athleteId === DELETED_ATHLETE_ID),
      ).toEqual({
        athleteId: DELETED_ATHLETE_ID,
        name: 'Ath Lete',
        isYou: false,
        aiAccess: false,
        reason: REASON,
      });
      expect(
        athletes.find((entry) => entry.athleteId === STRANGER_ATHLETE_ID),
      ).toEqual({
        athleteId: STRANGER_ATHLETE_ID,
        name: 'Str Anger',
        isYou: false,
        aiAccess: true,
      });
      expect(
        errorOf(
          await call('get_athlete_context', { athleteId: DELETED_ATHLETE_ID }),
        ),
      ).toBe(REASON);
    });

    it('keeps the reviewed tools of ChatGPT as they are, with the reason as an error', async () => {
      const { client, call } = await connectAs(
        await principalOfCoach('chatgpt'),
      );
      const tool = (await client.listTools()).tools.find(
        ({ name }) => name === 'list_athletes',
      );
      expect(JSON.stringify(tool)).not.toMatch(/aiAccess/);
      const listed = data<{ athletes: { athleteId: number }[] }>(
        await call('list_athletes'),
      );
      expect(listed.athletes).not.toContainEqual(
        expect.objectContaining({ athleteId: DELETED_ATHLETE_ID }),
      );
      expect(
        errorOf(
          await call('get_athlete_context', { athleteId: DELETED_ATHLETE_ID }),
        ),
      ).toBe(REASON);
    });

    it('keeps the library of a coach nobody allowed yet, and says why the rest is empty', async () => {
      await prisma.mcpCoachAccess.deleteMany();
      await prisma.trainingPlanTemplate.create({
        data: {
          name: 'My plan',
          weeks: 1,
          content: { cycles: [] },
          userId: COACH_USER_ID,
        },
      });
      const { call } = await connectAs(
        withoutProfile(await principalOfCoach()),
      );
      expect(data(await call('list_plans'))).toMatchObject({
        library: [{ name: 'My plan' }],
        applied: [],
      });
      for (const name of ['get_athletes_overview', 'get_athlete_context']) {
        const error = errorOf(await call(name));
        expect(error).toContain('None of the athletes you coach has allowed');
        expect(error).toContain('Ath Lete');
        expect(error).toContain('Str Anger');
      }
    });

    it('asks which athlete is meant when only one of several allowed it', async () => {
      const { call } = await connectAs(
        withoutProfile(await principalOfCoach()),
      );
      expect(errorOf(await call('get_athlete_context'))).toMatch(
        /several athletes/,
      );
    });

    it('still gives the coach the conversation of an athlete who allowed it', async () => {
      const { call } = await connectAs(await principalOfCoach());
      const { messages } = data<{ messages: { text: string }[] }>(
        await call('get_messages', { athleteId: STRANGER_ATHLETE_ID }),
      );
      // Not the group the withheld athlete also writes in
      expect(messages.map((message) => message.text)).toEqual(['Hello']);
    });
  });
});
