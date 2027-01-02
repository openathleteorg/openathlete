import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';

import { type ApiEnvSchemaType, withImagesAsLabel } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';
import { maskEmail } from 'src/common/utils/mask-email';
import {
  buildMessageThreadNotificationEmail,
  messageThreadNotificationSubject,
} from 'src/modules/notification/emails/templates/message-thread-notification.template';
import { EmailTransportService } from 'src/modules/notification/services/email-transport.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

const TEN_MINUTES_IN_MS = 10 * 60 * 1000;
const ONE_HOUR_IN_MS = 60 * 60 * 1000;
/** The latest messages an email quotes; its first line gives their number */
const MAX_MESSAGES_SHOWN = 10;

@Injectable()
export class MessageNotificationScheduler {
  private readonly logger = new Logger(MessageNotificationScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<ApiEnvSchemaType, true>,
    private readonly emailTransport: EmailTransportService,
  ) {}

  // Run every minute to evaluate which threads need a grouped notification
  @Cron('* * * * *')
  async sendBatchedMessageNotifications() {
    const appUrl = this.configService.get('APP_URL');
    if (!appUrl || !this.emailTransport.isEnabled()) return;

    const now = new Date();
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000); // safety window

    const participants = await this.prisma.messageThreadParticipant.findMany({
      where: {
        user: {
          email: {
            not: '',
          },
        },
        // Only threads with something to announce: every minute, it loaded
        // every participant of every thread
        thread: {
          messages: {
            some: { activityNotice: null, createdAt: { gte: since } },
          },
        },
      },
      include: {
        user: {
          select: {
            userId: true,
            email: true,
            firstName: true,
            lastName: true,
            language: true,
          },
        },
        thread: {
          include: {
            messages: {
              where: {
                activityNotice: null,
                createdAt: {
                  gte: since,
                },
              },
              include: {
                sender: {
                  select: {
                    firstName: true,
                    lastName: true,
                  },
                },
                readReceipts: true,
              },
              orderBy: {
                createdAt: 'asc',
              },
            },
          },
        },
      },
    });

    const inboxUrl = `${appUrl.replace(/\/$/, '')}/dashboard/messages`;

    // One email per person, whatever the number of conversations: comments left
    // on forty-five planned sessions once sent forty-five emails
    const byUser = new Map<number, typeof participants>();
    for (const participant of participants) {
      const { userId } = participant.user;
      byUser.set(userId, [...(byUser.get(userId) ?? []), participant]);
    }

    for (const own of byUser.values()) {
      const { user } = own[0];
      const threads = own
        .map(({ thread, lastNotificationAt, ...participant }) => ({
          ...participant,
          title: thread.title,
          unread: thread.messages.filter(
            (message) =>
              message.senderId !== user.userId &&
              !(
                lastNotificationAt && message.createdAt <= lastNotificationAt
              ) &&
              !message.readReceipts.some((rr) => rr.userId === user.userId),
          ),
        }))
        .filter((thread) => thread.unread.length > 0);
      if (threads.length === 0) continue;

      const unread = threads
        .flatMap((thread) => thread.unread)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      const newest = unread[unread.length - 1].createdAt;

      // Wait for a pause in the writing, an hour at most
      if (
        now.getTime() - newest.getTime() < TEN_MINUTES_IN_MS &&
        now.getTime() - unread[0].createdAt.getTime() < ONE_HOUR_IN_MS
      ) {
        continue;
      }

      const language = user.language ?? Language.FR;
      const ids = threads.map((thread) => thread.messageThreadParticipantId);

      try {
        // Claimed before the email goes: the API and the worker both run this
        // schedule, and each sent its own copy
        const claimed = await this.prisma.messageThreadParticipant.updateMany({
          where: {
            messageThreadParticipantId: { in: ids },
            OR: [
              { lastNotificationAt: null },
              { lastNotificationAt: { lt: newest } },
            ],
          },
          data: { lastNotificationAt: newest },
        });
        if (claimed.count === 0) continue;

        const { html, text } = buildMessageThreadNotificationEmail({
          threadTitle: threads[0].title,
          threadCount: threads.length,
          messageCount: unread.length,
          messages: unread.slice(-MAX_MESSAGES_SHOWN).map((message) => {
            const senderFirstName = message.sender.firstName || '';
            const senderLastName = message.sender.lastName || '';
            const senderName =
              `${senderFirstName} ${senderLastName}`.trim() || 'OpenAthlete';

            // An email cannot show the images: a camera stands for each
            const content = withImagesAsLabel(message.content || '', '📷');
            const snippet =
              content.length > 240
                ? `${content.slice(0, 237).trimEnd()}...`
                : content;

            return {
              senderName,
              contentSnippet: snippet,
              createdAtIso: message.createdAt.toISOString(),
            };
          }),
          inboxUrl,
          language,
        });

        try {
          await this.emailTransport.send({
            to: user.email,
            subject: messageThreadNotificationSubject(language),
            html,
            text,
            kind: 'message_thread',
          });
        } catch (error) {
          // Not sent: given back, so that the next run tries again
          await Promise.all(
            own
              .filter((p) => ids.includes(p.messageThreadParticipantId))
              .map((p) =>
                this.prisma.messageThreadParticipant.update({
                  where: {
                    messageThreadParticipantId: p.messageThreadParticipantId,
                  },
                  data: { lastNotificationAt: p.lastNotificationAt },
                }),
              ),
          );
          throw error;
        }
      } catch (error) {
        this.logger.error(
          `Failed to send message-thread-notification email to ${maskEmail(user.email)}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }
}
