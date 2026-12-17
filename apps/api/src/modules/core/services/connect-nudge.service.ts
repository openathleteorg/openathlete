import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  ApiEnvSchemaType,
  CONNECT_REMINDER_EVERY_DAYS,
  CONNECT_REMINDER_TOO_SOON,
} from '@openathlete/shared';

import { SendEmailEvent } from 'src/events';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

const DAY_MS = 24 * 3_600_000;

/**
 * A coach reminds an athlete who connected no watch to do so: the email of
 * the getting-started series, in the coach's name, when the coach asks.
 */
@Injectable()
export class ConnectNudgeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly events: EventEmitter2,
  ) {}

  /** @returns when the reminder left */
  async remind(coachUserId: number, athleteId: number, now = new Date()) {
    const link = await this.prisma.coachAthlete.findFirst({
      where: { userId: coachUserId, athleteId },
      select: {
        coachAthleteId: true,
        user: { select: { firstName: true, lastName: true } },
        athlete: {
          select: {
            user: {
              select: { email: true, firstName: true, demoOwnerId: true },
            },
            providerAccounts: {
              where: { status: 'active' },
              select: { providerAccountId: true },
              take: 1,
            },
          },
        },
      },
    });
    if (!link) throw new NotFoundException('Athlete not found');
    // A demo athlete has no inbox, and a connected one needs no reminder
    if (
      link.athlete.user.demoOwnerId !== null ||
      link.athlete.providerAccounts.length > 0
    ) {
      throw new BadRequestException('This athlete needs no reminder');
    }

    const since = new Date(
      now.getTime() - CONNECT_REMINDER_EVERY_DAYS * DAY_MS,
    );
    const tooSoon = () =>
      new HttpException(
        { message: 'Reminded recently', code: CONNECT_REMINDER_TOO_SOON },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    // Whoever reminded: an athlete with two coaches gets one email, not two
    const recent = await this.prisma.coachAthlete.findFirst({
      where: { athleteId, connectRemindedAt: { gt: since } },
      select: { coachAthleteId: true },
    });
    if (recent) throw tooSoon();
    // The claim settles a double click: one of the two finds the date set
    const claimed = await this.prisma.coachAthlete.updateMany({
      where: {
        coachAthleteId: link.coachAthleteId,
        OR: [
          { connectRemindedAt: null },
          { connectRemindedAt: { lte: since } },
        ],
      },
      data: { connectRemindedAt: now },
    });
    if (claimed.count !== 1) throw tooSoon();

    const appUrl = this.config.get('APP_URL').replace(/\/$/, '');
    this.events.emit(
      SendEmailEvent.SLUG,
      new SendEmailEvent({
        type: 'connect-nudge',
        to: link.athlete.user.email,
        params: {
          coachName: `${link.user.firstName} ${link.user.lastName}`.trim(),
          name: link.athlete.user.firstName || undefined,
          url: `${appUrl}/dashboard/settings?tab=connectors`,
        },
      }),
    );
    return { remindedAt: now.toISOString() };
  }
}
