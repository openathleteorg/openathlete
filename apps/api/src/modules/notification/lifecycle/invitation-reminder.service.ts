import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { ApiEnvSchemaType, EmailLanguage } from '@openathlete/shared';

import { maskEmail } from 'src/common/utils/mask-email';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { buildAthleteInvitationReminderEmail } from '../emails/templates/athlete-invitation-reminder.template';
import { EmailTransportService } from '../services/email-transport.service';
import { LIST_REASONS } from './email-lists';
import {
  REMINDER_DAYS,
  ReminderState,
  dueInvitationReminder,
} from './invitation-reminder';
import { ListEmailConfig, unsubscribeHeaders } from './list-email';
import { createUnsubscribeToken } from './unsubscribe-token';

const DAY = 24 * 3_600_000;

export interface InvitationReminderJob {
  athleteInvitationId: number;
  /** The count the invitation holds once this reminder left: 1, then 2 */
  reminder: 1 | 2;
}

/**
 * Reminds the people a coach invited by email, and who have no account yet,
 * of their invitation: twice, then never again (see dueInvitationReminder).
 * Those who have an account answer the invitation in the app.
 */
@Injectable()
export class InvitationReminderService {
  private readonly logger = new Logger(InvitationReminderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly transport: EmailTransportService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
  ) {}

  /** Whether the invitation can be reminded at all */
  private static readonly REMINDABLE = {
    token: { not: null },
    status: null,
    remindersStoppedAt: null,
    reminderCount: { lt: REMINDER_DAYS.length },
  };

  private async hasAccount(emails: string[]): Promise<Set<string>> {
    const users = await this.prisma.user.findMany({
      where: { email: { in: emails } },
      select: { email: true },
    });
    return new Set(users.map((user) => user.email));
  }

  /** The reminders to send now */
  async due(now: Date): Promise<InvitationReminderJob[]> {
    if (!this.transport.isEnabled()) return [];
    const invitations = await this.prisma.athleteInvitation.findMany({
      where: {
        ...InvitationReminderService.REMINDABLE,
        createdAt: { lte: new Date(now.getTime() - REMINDER_DAYS[0] * DAY) },
      },
      select: {
        athleteInvitationId: true,
        email: true,
        createdAt: true,
        reminderCount: true,
        remindedAt: true,
      },
    });
    const due = invitations.flatMap((invitation) => {
      const reminder = dueInvitationReminder(invitation, now);
      return reminder ? [{ invitation, reminder }] : [];
    });
    if (due.length === 0) return [];
    const registered = await this.hasAccount(
      due.map(({ invitation }) => invitation.email),
    );
    return due
      .filter(({ invitation }) => !registered.has(invitation.email))
      .map(({ invitation, reminder }) => ({
        athleteInvitationId: invitation.athleteInvitationId,
        reminder,
      }));
  }

  /**
   * Claims the reminder, then sends it; gives the claim back and throws when
   * sending fails, so the job tries again. Not on its last attempt: an
   * address that takes no email counts as reminded, and is not tried again
   * every hour.
   * @returns whether this call sent it
   */
  async send(
    job: InvitationReminderJob,
    now: Date,
    lastAttempt = false,
  ): Promise<boolean> {
    if (!this.transport.isEnabled()) return false;
    const invitation = await this.prisma.athleteInvitation.findFirst({
      where: {
        ...InvitationReminderService.REMINDABLE,
        athleteInvitationId: job.athleteInvitationId,
      },
      select: {
        athleteInvitationId: true,
        email: true,
        token: true,
        createdAt: true,
        reminderCount: true,
        remindedAt: true,
        user: { select: { firstName: true, lastName: true, language: true } },
      },
    });
    // Answered, cancelled, stopped or already reminded since it was queued
    if (
      !invitation ||
      dueInvitationReminder(invitation, now) !== job.reminder
    ) {
      return false;
    }
    if ((await this.hasAccount([invitation.email])).size > 0) return false;

    const before: Pick<ReminderState, 'reminderCount' | 'remindedAt'> = {
      reminderCount: invitation.reminderCount,
      remindedAt: invitation.remindedAt,
    };
    const id = invitation.athleteInvitationId;
    // The reminder also gives the link its seven days again
    const claimed = await this.prisma.athleteInvitation.updateMany({
      where: { athleteInvitationId: id, reminderCount: before.reminderCount },
      data: { reminderCount: job.reminder, remindedAt: now },
    });
    if (claimed.count !== 1) return false;

    try {
      const config = this.listConfig();
      // The invitee has no account: the coach's language, as the invitation
      const language = invitation.user.language as EmailLanguage;
      const email = buildAthleteInvitationReminderEmail({
        coachName: `${invitation.user.firstName} ${invitation.user.lastName}`,
        url: `${config.appUrl}/auth/create-account?invitation=${invitation.token}`,
        last: job.reminder === REMINDER_DAYS.length,
        language,
        footer: {
          kind: 'list',
          reason: LIST_REASONS.invitation[language],
          unsubscribeUrl: `${config.appUrl}/emails/unsubscribe?token=${createUnsubscribeToken(config.secret, id, 'invitation')}`,
        },
      });
      await this.transport.send({
        to: invitation.email,
        subject: email.subject,
        html: email.html,
        text: email.text,
        kind: 'athlete_invitation_reminder',
        idempotencyKey: `openathlete-invitation-reminder-${id}-${job.reminder}`,
        headers: unsubscribeHeaders(config, id, 'invitation'),
      });
      return true;
    } catch (error) {
      if (!lastAttempt) {
        await this.prisma.athleteInvitation.updateMany({
          where: { athleteInvitationId: id, reminderCount: job.reminder },
          data: before,
        });
      }
      this.logger.warn(
        `Reminder ${job.reminder} of invitation ${id} to ${maskEmail(invitation.email)} failed`,
      );
      throw error;
    }
  }

  private listConfig(): ListEmailConfig {
    const appUrl = this.config.get('APP_URL').replace(/\/$/, '');
    return {
      secret: this.config.get('JWT_SECRET_KEY'),
      appUrl,
      apiUrl: (this.config.get('API_PUBLIC_URL') ?? `${appUrl}/api`).replace(
        /\/$/,
        '',
      ),
    };
  }
}
