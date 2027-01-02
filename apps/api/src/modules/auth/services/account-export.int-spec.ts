import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import {
  COACH_USER_ID,
  DELETED_USER_ID as USER_ID,
  accountFixtureSql,
} from './account-deletion.fixture';
import {
  ACCOUNT_EXPORT_FORMAT,
  AccountExportService,
} from './account-export.service';

// Integration test: needs a migrated, disposable PostgreSQL database.
const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl) {
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );
}

/**
 * Tables holding a user's or athlete's rows, and where they go in the
 * export. A new table referencing them must be added to one of the lists:
 * the test below fails until it is.
 */
const EXPORTED_TABLES = [
  'agent_thread',
  'ai_credential',
  'ai_custom_instruction',
  'ai_insight',
  'ai_model_preference',
  'ai_usage',
  'athlete',
  'athlete_availability',
  'athlete_group',
  'athlete_group_member',
  'athlete_group_staff',
  'athlete_injury',
  'athlete_metric',
  'athlete_settings',
  'club_member',
  'club_session_attendance',
  'coach_athlete',
  'coach_metric_threshold',
  'coach_monitoring_episode',
  'coach_activity_alert_settings',
  'coach_note',
  'coach_route',
  'coach_search_request',
  'coach_notebook',
  'custom_exercise',
  'custom_metric',
  'custom_metric_value',
  'stored_file',
  'cycle',
  'equipment',
  'event',
  'garmin_personal_connection',
  'event_template',
  'lifecycle_email',
  'mcp_coach_access',
  'menstrual_day_log',
  'menstrual_period',
  'menstrual_settings',
  'menstrual_share',
  'message',
  'provider_account',
  'questionnaire',
  'record',
  'scheduled_message',
  'sleep_night',
  'subscription',
  'supporter_payment',
  'training_load_calculation',
  'training_plan',
  'training_plan_template',
  'training_zone',
  // The profile; the inviter (referred_by_id) is exported by first name only
  'user',
  'workout_block',
  'world_badge',
  'world_effort',
  'world_goal',
  'world_purchase',
  'world_ride_day',
  'world_wallet',
];
const NOT_EXPORTED_TABLES = {
  metric_batch: 'undo copies of a bulk entry, kept a day',
  metric_batch_entry:
    'undo copies of a bulk entry, kept a day; the values are exported as metrics',
  coach_monitoring_check:
    'technical: when the automatic alerts last looked at an athlete',
  garmin_personal_metric_day:
    'technical daily import progress and leases; wellness values are exported through athlete_metric',
  garmin_personal_item:
    'technical source identity, local deletion and processing receipts; activity data is exported through events',
  activity_chat_notice:
    'automatic delivery/suppression receipts, not human-authored content',
  athlete_invitation: 'pending invitations sent to other people',
  club_invitation: 'invitations to a club, sent to other people',
  club_session:
    "sessions planned for a club's athletes: the club's, not the coach's",
  club_session_target_notice:
    'receipts of which skipped members a coach was told about, no content',
  coach_invitation: 'pending invitations, also other people’s data',
  event_template_folder: 'exported with each template, by name',
  mcp_grant:
    'accesses given to AI agents and to the user’s devices: hashed secrets and connection metadata, listed in Settings',
  message_read_receipt: 'read markers, no content',
  migration_import:
    'receipts of imports from other platforms; what they created is exported as sessions, templates and metrics',
  migration_item: 'links from imported rows to their source ids',
  message_thread_participant: 'conversation membership, no content',
  provider_workout_export: 'technical sync state with providers',
  oauth_authorization_code: 'short-lived OAuth secrets, hashed',
  token: 'password reset and invitation secrets',
  user: 'the account itself is exported as user; demo_owner_id only links the sample demo athletes a coach added',
};

/** The parts of the export document these tests read. */
interface ExportDocument {
  format: string;
  user: Record<string, unknown>;
  athlete: {
    metrics: unknown[];
    sleepNights: unknown[];
    trainingZones: { values: unknown[] }[];
    injuries: unknown[];
    menstrualSettings: unknown;
    menstrualPeriods: unknown[];
    menstrualDayLogs: unknown[];
    menstrualShares: unknown[];
    mcpCoachAccesses: unknown[];
    cycles: { weeks: unknown[] }[];
    providerAccounts: unknown[];
  };
  coaching: { coaches: unknown[] };
  templates: { event: { name: string } }[];
  trainingPlanLibrary: { name: string }[];
  aiAssistant: { messages: { blocks: { content: string }[] }[] }[];
  coachNotes: { title: string }[];
  questionnaires: { title: string; questions: { label: string }[] }[];
  customExercises: { name: string }[];
  workoutBlocks: { name: string }[];
  coachRoutes: { name: string; points: unknown }[];
  aiSettings: { keys: unknown[]; instructions: unknown[] };
  messages: unknown[];
  events: {
    eventId: number;
    training?: { workout: { steps: unknown[] }; route: unknown };
    activity?: {
      feedbackQuestions: unknown[];
      stream?: unknown;
      file: unknown;
    };
    questionnaire?: {
      answers: { valueNumber: number | null; question: { label: string } }[];
    };
  }[];
}

describe('AccountExportService (PostgreSQL)', () => {
  let prisma: PrismaService;
  let service: AccountExportService;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    service = new AccountExportService(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) {
      await prisma.$executeRawUnsafe(sql);
    }
    await prisma.$executeRawUnsafe(
      `UPDATE event_activity SET stream = '{"heartrate":[120,135]}' WHERE event_activity_id = 3501`,
    );
  });

  async function exportOf(userId: number, includeStreams = false) {
    let text = '';
    let ended = false;
    await service.export(
      userId,
      {
        write: (chunk: string) => (text += chunk),
        end: () => (ended = true),
      },
      { includeStreams },
    );
    expect(ended).toBe(true);
    return { text, data: JSON.parse(text) as ExportDocument };
  }

  it('exports the account as one JSON document', async () => {
    const { data } = await exportOf(USER_ID);

    expect(data.format).toBe(ACCOUNT_EXPORT_FORMAT);
    expect(data.user).toMatchObject({
      email: 'athlete@example.com',
      firstName: 'Ath',
      subscription: { plan: 'SUPPORTER' },
      coachSearchRequest: { sport: 'RUNNING', goal: 'First marathon' },
      // What was paid, without Stripe's identifiers
      supporterPayments: [
        { amountCents: 5000, currency: 'eur', months: 12, refundedAt: null },
      ],
    });
    expect(JSON.stringify(data.user)).not.toContain('pi_deleted');
    // The code of their own invitation link; nobody invited them
    expect(data.user).toMatchObject({
      referralCode: 'athlete-code',
      referredBy: null,
    });
    expect(data.athlete.metrics).toHaveLength(1);
    expect(data.athlete.sleepNights).toHaveLength(1);
    expect(data.athlete.trainingZones[0].values).toHaveLength(1);
    expect(data.athlete.injuries).toHaveLength(1);
    expect(data.athlete.cycles[0].weeks).toHaveLength(1);
    expect(data.athlete.providerAccounts).toEqual([
      expect.objectContaining({ provider: 'GARMIN', status: 'active' }),
    ]);
    expect(data.coaching.coaches).toEqual([
      expect.objectContaining({ firstName: 'Co', lastName: 'Ach' }),
    ]);
    expect(data.templates[0].event.name).toBe('Template');
    expect(data.trainingPlanLibrary).toEqual([
      expect.objectContaining({ name: 'Library plan' }),
    ]);
    expect(data.customExercises).toEqual([
      expect.objectContaining({ name: 'Pistol squat' }),
    ]);
    expect(data.workoutBlocks).toEqual([
      expect.objectContaining({ name: 'My warm-up' }),
    ]);
    expect(data.coachRoutes).toEqual([
      expect.objectContaining({
        name: 'Heath loop',
        sport: 'GRAVEL_RIDE',
        points: [
          [51.05, 13.73, 110],
          [51.06, 13.74, null],
        ],
      }),
    ]);
    expect(data.aiAssistant[0].messages[0].blocks[0].content).toBe('hi');
    // The notes the user wrote, never those their coach wrote about them
    expect(data.coachNotes.map((note) => note.title)).toEqual([
      'Coach',
      'Mine',
    ]);
    // The questionnaires the user wrote as a coach
    expect(
      data.questionnaires.map((questionnaire) => questionnaire.title),
    ).toEqual(['Check-in', 'Draft']);
    expect(data.aiSettings.keys).toEqual([
      expect.objectContaining({ provider: 'openai', apiKeyHint: '••••1234' }),
    ]);
    expect(data.aiSettings.instructions).toEqual([
      expect.objectContaining({
        task: 'EVENT_GENERATION',
        instructions: 'Warm up in zone 1',
      }),
    ]);
  });

  it('includes every event with its workout and activity', async () => {
    await prisma.eventTraining.update({
      where: { eventTrainingId: 3101 },
      data: { objectives: ['ENDURANCE', 'CLIMBING'] },
    });
    const { data } = await exportOf(USER_ID);

    expect(data.events.map((event) => event.eventId)).toEqual([
      3001, 3002, 3003, 3004, 3006,
    ]);
    // The athlete's answers, with the question each one answers
    expect(data.events[4].questionnaire?.answers).toEqual([
      expect.objectContaining({
        valueNumber: 4,
        question: expect.objectContaining({ label: 'Fatigue' }),
      }),
    ]);
    const training = data.events[0].training;
    expect(training).toMatchObject({ objectives: ['ENDURANCE', 'CLIMBING'] });
    expect(training?.workout.steps.length).toBeGreaterThan(0);
    expect(training?.route).toMatchObject({
      name: 'River loop',
      points: [
        [51.05, 13.73, 110],
        [51.06, 13.74, null],
      ],
    });
    const activity = data.events[1].activity;
    expect(activity).toMatchObject({ distance: 10000, sport: 'RUNNING' });
    expect(activity?.feedbackQuestions).toHaveLength(1);
    expect(activity?.stream).toBeUndefined();
  });

  it('describes the original file of an activity, without its place in the bucket', async () => {
    const { data, text } = await exportOf(USER_ID);

    expect(data.events[1].activity?.file).toMatchObject({
      format: 'FIT',
      size: 100,
      sha256: 'fixture-sha256',
    });
    expect(text).not.toContain('activity-files/run');
  });

  it('includes activity streams only when asked', async () => {
    const { data } = await exportOf(USER_ID, true);

    expect(data.events[1].activity?.stream).toEqual({ heartrate: [120, 135] });
  });

  it('only exports the messages the user wrote', async () => {
    const { data } = await exportOf(USER_ID);

    expect(data.messages).toEqual([
      expect.objectContaining({ content: 'Thanks' }),
    ]);
  });

  it('never exports secrets', async () => {
    const { text } = await exportOf(USER_ID, true);

    for (const secret of [
      '"password"',
      '"pushToken"',
      '"accessToken"',
      '"refreshToken"',
      '"encryptedApiKey"',
      'v1:a:b:c',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("does not contain the coach's own data", async () => {
    const { text } = await exportOf(USER_ID);
    const coach = await exportOf(COACH_USER_ID);

    expect(text).not.toContain('coach@example.com');
    // The athlete invited the coach: named, by first name only
    expect(coach.data.user).toMatchObject({ referredBy: { firstName: 'Ath' } });
    expect(coach.text).not.toContain('athlete@example.com');
    expect(coach.text).not.toContain('athlete-code');
    expect(coach.text).not.toContain('"referredById"');
    // As an athlete, the coach has only the questionnaires sent to them
    expect(coach.data.events.map((event) => event.eventId)).toEqual([
      3007, 3008,
    ]);
  });

  it('exports the menstrual cycle to the athlete, never to their coach', async () => {
    const { data } = await exportOf(USER_ID);
    expect(data.athlete.menstrualSettings).toMatchObject({
      hormonalContraception: false,
    });
    expect(data.athlete.menstrualPeriods).toEqual([
      expect.objectContaining({ startDate: '2026-01-02T00:00:00.000Z' }),
    ]);
    expect(data.athlete.menstrualDayLogs).toEqual([
      expect.objectContaining({
        flow: 'HEAVY',
        symptoms: [{ symptom: 'CRAMPS', severity: 2 }],
      }),
    ]);
    expect(data.athlete.menstrualShares).toEqual([
      expect.objectContaining({ coach: { firstName: 'Co', lastName: 'Ach' } }),
    ]);
    expect(data.athlete.mcpCoachAccesses).toEqual([
      expect.objectContaining({ coach: { firstName: 'Co', lastName: 'Ach' } }),
    ]);

    // The coach has a tracking of their own, and only that one
    const coach = await exportOf(COACH_USER_ID);
    expect(coach.data.athlete.menstrualPeriods).toHaveLength(1);
    expect(coach.data.athlete.menstrualDayLogs).toEqual([
      expect.objectContaining({
        symptoms: [{ symptom: 'HEADACHE', severity: 2 }],
      }),
    ]);
    expect(coach.text).not.toContain('CRAMPS');
  });

  it('decides, for every table holding user data, whether it is exported', async () => {
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT DISTINCT tc.table_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.constraint_column_usage ccu
        ON tc.constraint_name = ccu.constraint_name
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND tc.table_schema = 'public'
        AND ccu.table_name IN ('user', 'athlete')`;

    const undecided = tables
      .map((row) => row.table_name)
      .filter(
        (table) =>
          !EXPORTED_TABLES.includes(table) && !(table in NOT_EXPORTED_TABLES),
      );
    expect(undecided).toEqual([]);
  });
});
