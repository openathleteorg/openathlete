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
  AI_ACCESS_REQUEST_EVERY_DAYS,
  AI_ACCESS_REQUEST_TOO_SOON,
  ApiEnvSchemaType,
  AthleteAiAccessDto,
} from '@openathlete/shared';

import { SendEmailEvent } from 'src/events';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

const DAY_MS = 24 * 3_600_000;

/**
 * The coach's side of the permission athletes give to their coach's AI
 * assistant: who gave it, and an email to ask those who did not. Only the
 * athlete can give it (McpCoachAccessService).
 */
@Injectable()
export class CoachAiAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly events: EventEmitter2,
  ) {}

  /** The coach's athletes, without the demo athlete, who is always allowed */
  async list(coachUserId: number): Promise<AthleteAiAccessDto[]> {
    const athletes = await this.prisma.athlete.findMany({
      where: {
        coachAthletes: { some: { userId: coachUserId } },
        user: { demoOwnerId: null },
      },
      select: {
        athleteId: true,
        user: { select: { firstName: true, lastName: true } },
        coachAthletes: {
          where: { userId: coachUserId },
          select: { aiAccessAskedAt: true },
        },
        mcpCoachAccesses: {
          where: { coachUserId },
          select: { athleteId: true },
        },
      },
      orderBy: [
        { user: { firstName: 'asc' } },
        { user: { lastName: 'asc' } },
        { athleteId: 'asc' },
      ],
    });
    return athletes.map((athlete) => ({
      athleteId: athlete.athleteId,
      ...athlete.user,
      allowed: athlete.mcpCoachAccesses.length > 0,
      askedAt: athlete.coachAthletes[0]?.aiAccessAskedAt ?? null,
    }));
  }

  /** @returns when the request left */
  async ask(coachUserId: number, athleteId: number, now = new Date()) {
    const link = await this.prisma.coachAthlete.findFirst({
      where: { userId: coachUserId, athleteId },
      select: {
        user: { select: { firstName: true, lastName: true } },
        athlete: {
          select: {
            user: { select: { email: true, demoOwnerId: true } },
            mcpCoachAccesses: {
              where: { coachUserId },
              select: { athleteId: true },
            },
          },
        },
      },
    });
    if (!link) throw new NotFoundException('Athlete not found');
    if (
      link.athlete.user.demoOwnerId !== null ||
      link.athlete.mcpCoachAccesses.length > 0
    ) {
      throw new BadRequestException('This athlete needs no request');
    }

    // The claim settles a double click: one of the two finds the date set.
    // Per coach, unlike the watch reminder: each coach asks for their own
    const claimed = await this.prisma.coachAthlete.updateMany({
      where: {
        userId: coachUserId,
        athleteId,
        OR: [
          { aiAccessAskedAt: null },
          {
            aiAccessAskedAt: {
              lte: new Date(
                now.getTime() - AI_ACCESS_REQUEST_EVERY_DAYS * DAY_MS,
              ),
            },
          },
        ],
      },
      data: { aiAccessAskedAt: now },
    });
    if (claimed.count === 0) {
      throw new HttpException(
        { message: 'Asked recently', code: AI_ACCESS_REQUEST_TOO_SOON },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const appUrl = this.config.get('APP_URL').replace(/\/$/, '');
    this.events.emit(
      SendEmailEvent.SLUG,
      new SendEmailEvent({
        type: 'ai-access-request',
        to: link.athlete.user.email,
        params: {
          coachName: `${link.user.firstName} ${link.user.lastName}`.trim(),
          url: `${appUrl}/dashboard/settings?tab=coaches`,
        },
      }),
    );
    return { askedAt: now.toISOString() };
  }
}
