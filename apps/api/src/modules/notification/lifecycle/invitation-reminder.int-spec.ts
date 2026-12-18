import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { ApiEnvSchemaType } from '@openathlete/shared';

import {
  COACH_USER_ID,
  accountFixtureSql,
} from 'src/modules/auth/services/account-deletion.fixture';
import { AthleteInvitationService } from 'src/modules/auth/services/athlete-invitation.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription';

import { EmailPreferencesController } from '../controllers/email-preferences.controller';
import {
  EmailTransportService,
  OutgoingEmail,
} from '../services/email-transport.service';
import { InvitationReminderService } from './invitation-reminder.service';

const databaseUrl = process.env.INTEGRATION_DATABASE_URL;
if (!databaseUrl)
  throw new Error(
    'INTEGRATION_DATABASE_URL must point to a disposable test database',
  );

const DAY = 24 * 3_600_000;
const SENT = new Date('2026-12-01T09:30:00Z');
const after = (days: number) => new Date(SENT.getTime() + days * DAY);

describe('invitation reminders (PostgreSQL)', () => {
  let prisma: PrismaService;
  let reminders: InvitationReminderService;
  let invitations: AthleteInvitationService;
  let preferences: EmailPreferencesController;
  const send = jest.fn<Promise<boolean>, [OutgoingEmail]>();

  const config = {
    get: (key: string) =>
      ({ APP_URL: 'https://app.test', JWT_SECRET_KEY: 'secret' })[key],
  } as unknown as ConfigService<ApiEnvSchemaType, true>;

  beforeAll(async () => {
    prisma = new PrismaService({ datasourceUrl: databaseUrl });
    await prisma.$connect();
    reminders = new InvitationReminderService(
      prisma,
      { isEnabled: () => true, send } as unknown as EmailTransportService,
      config,
    );
    invitations = new AthleteInvitationService(
      prisma,
      config,
      { emit: jest.fn() } as unknown as EventEmitter2,
      {
        assertCanAddAthlete: jest.fn().mockResolvedValue(undefined),
        hasRoomForAthlete: jest.fn().mockResolvedValue(true),
      } as unknown as FeatureAccessService,
    );
    preferences = new EmailPreferencesController(prisma, config);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    send.mockReset().mockResolvedValue(true);
    const tables = await prisma.$queryRaw<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'`;
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`,
    );
    for (const sql of accountFixtureSql) await prisma.$executeRawUnsafe(sql);
  });

  const invite = (email: string, token: string, createdAt = SENT) =>
    prisma.athleteInvitation.create({
      data: { email, token, userId: COACH_USER_ID, createdAt },
    });
  const read = (athleteInvitationId: number) =>
    prisma.athleteInvitation.findUniqueOrThrow({
      where: { athleteInvitationId },
    });
  /** Runs the hour's reminders, as the scheduler and its jobs do */
  const run = async (now: Date) => {
    const due = await reminders.due(now);
    for (const job of due) await reminders.send(job, now);
    return due;
  };

  it('reminds the invitee after three and seven days, then never again', async () => {
    const { athleteInvitationId: id } = await invite('ana@example.com', 'tok');

    expect(await run(after(2))).toEqual([]);
    expect(await run(after(3))).toEqual([
      { athleteInvitationId: id, reminder: 1 },
    ]);
    // The same hour again, and the days between
    expect(await run(after(3))).toEqual([]);
    expect(await run(after(5))).toEqual([]);
    expect(await run(after(7))).toEqual([
      { athleteInvitationId: id, reminder: 2 },
    ]);
    for (const days of [8, 9, 14, 60])
      expect(await run(after(days))).toEqual([]);

    expect(send).toHaveBeenCalledTimes(2);
    const [first, last] = send.mock.calls.map(([email]) => email);
    expect(first.to).toBe('ana@example.com');
    // In the name of the coach, with the invitation's link and a way out
    expect(first.subject).toContain('Co Ach');
    expect(first.text).toContain(
      'https://app.test/auth/create-account?invitation=tok',
    );
    expect(first.text).toMatch(
      new RegExp(`/emails/unsubscribe\\?token=${id}\\.invitation\\.`),
    );
    expect(first.headers?.['List-Unsubscribe']).toContain(`${id}.invitation.`);
    expect(first.text).not.toContain('dernier rappel');
    expect(last.text).toContain('dernier rappel');
    expect(first.idempotencyKey).not.toBe(last.idempotencyKey);
  });

  it('keeps the link working seven days after a reminder', async () => {
    const ago = (days: number) => new Date(Date.now() - days * DAY);
    const { athleteInvitationId } = await invite(
      'ana@example.com',
      'tok',
      ago(13),
    );
    const reminded = (remindedAt: Date) =>
      prisma.athleteInvitation.update({
        where: { athleteInvitationId },
        data: { reminderCount: 2, remindedAt },
      });

    await reminded(ago(6));
    expect(await invitations.verifyInvitationToken('tok')).not.toBeNull();
    await reminded(ago(8));
    expect(await invitations.verifyInvitationToken('tok')).toBeNull();
  });

  it('sends one reminder to an invitation already older than a week', async () => {
    const { athleteInvitationId: id } = await invite('old@example.com', 'old');

    const sentOn: number[] = [];
    for (let days = 30; days < 45; days++) {
      if ((await run(after(days))).length > 0) sentOn.push(days);
    }
    expect(sentOn).toHaveLength(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].text).toContain('dernier rappel');
    expect((await read(id)).reminderCount).toBe(2);
  });

  it('leaves alone who has an account, who answered and who said stop', async () => {
    await invite('athlete@example.com', 'has-account');
    const refused = await invite('refused@example.com', 'refused');
    await prisma.athleteInvitation.update({
      where: { athleteInvitationId: refused.athleteInvitationId },
      data: { status: 'REJECTED' },
    });
    const stopped = await invite('stopped@example.com', 'stopped');
    const other = await invite('stopped@example.com', 'other-coach');

    // The link at the foot of a reminder stops every one to that address
    const token = `${stopped.athleteInvitationId}.invitation.`;
    await expect(preferences.unsubscribe(`${token}forged`)).rejects.toThrow(
      'Invalid token',
    );
    await run(after(3));
    const link = send.mock.calls
      .map(([email]) => email.text ?? '')
      .join('\n')
      .match(new RegExp(`token=(${token.replace(/\./g, '\\.')}[\\w-]+)`));
    expect(link).not.toBeNull();
    expect(send).toHaveBeenCalledTimes(2);
    await preferences.unsubscribe(link![1]);
    expect((await read(other.athleteInvitationId)).remindersStoppedAt).not.toBe(
      null,
    );

    send.mockClear();
    expect(await run(after(7))).toEqual([]);
    expect(send).not.toHaveBeenCalled();

    // Changing their mind on the page brings the last reminder back
    await preferences.resubscribe(link![1]);
    expect(await run(after(7))).toHaveLength(2);
  });

  it('keeps the stop when the coach invites the address again', async () => {
    const first = await invite('ana@example.com', 'tok', new Date(0));
    await prisma.athleteInvitation.update({
      where: { athleteInvitationId: first.athleteInvitationId },
      data: { remindersStoppedAt: new Date() },
    });

    const again = await invitations.createInvitation(
      COACH_USER_ID,
      'ana@example.com',
    );
    expect(again.athleteInvitationId).not.toBe(first.athleteInvitationId);
    expect(again.remindersStoppedAt).not.toBeNull();
  });

  it('tries again after a failed send, but not after the last attempt', async () => {
    const { athleteInvitationId: id } = await invite('ana@example.com', 'tok');
    const job = { athleteInvitationId: id, reminder: 1 as const };
    send.mockRejectedValue(new Error('provider down'));

    await expect(reminders.send(job, after(3))).rejects.toThrow(
      'provider down',
    );
    expect(await read(id)).toMatchObject({
      reminderCount: 0,
      remindedAt: null,
    });

    await expect(reminders.send(job, after(3), true)).rejects.toThrow(
      'provider down',
    );
    expect((await read(id)).reminderCount).toBe(1);
    expect(await reminders.due(after(3))).toEqual([]);
  });
});
