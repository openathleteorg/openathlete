import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { InvitationStatus } from '@openathlete/database';
import {
  ApiEnvSchemaType,
  DEMO_ATHLETE_NOT_ALLOWED,
  INVITATION_RESENT_RECENTLY,
  INVITE_ATHLETE_RESULT,
  InviteAthletesResponseDto,
  invitationResendableAt,
  isValidInvitationEmail,
} from '@openathlete/shared';

import { isDemoEmail } from 'src/common/utils/demo-athlete';
import { maskEmail } from 'src/common/utils/mask-email';
import { SendEmailEvent } from 'src/events';
import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { linkCoachAndAthlete } from 'src/modules/club/club-access';
import { invitationExpired } from 'src/modules/notification/lifecycle/invitation-reminder';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription';

import {
  InvitationBadRequestException,
  InvitationConflictException,
  invitationRefusalCode,
} from './athlete-invitation.errors';
import {
  athleteJoinedEmail,
  athleteWaitingEmail,
  holdForCoach,
  settleWaiting,
} from './coach-waiting';

/**
 * Invitations the athlete can still answer. One sent before the account
 * existed has no status: the link accepts it on sign-up, and an athlete who
 * signed up without the link (from the app stores, say) answers it in the
 * app like any other.
 */
const OPEN_STATUSES = [{ status: InvitationStatus.PENDING }, { status: null }];

const isOpen = (status: InvitationStatus | null) =>
  status === null || status === InvitationStatus.PENDING;

@Injectable()
export class AthleteInvitationService {
  private readonly logger = new Logger(AthleteInvitationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private configService: ConfigService<ApiEnvSchemaType, true>,
    private eventEmitter: EventEmitter2,
    @Inject(forwardRef(() => FeatureAccessService))
    private featureAccessService: FeatureAccessService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  private async reportLinked(coachUserId: number, athleteId: number) {
    await this.analytics?.capture(coachUserId, 'athlete_linked', {
      invited_by: 'coach',
    });
    await this.analytics?.captureForAthlete(athleteId, 'coach_linked', {
      invited_by: 'coach',
    });
  }

  async generateInvitationToken(): Promise<string> {
    return randomUUID();
  }

  async createInvitation(coachUserId: number, email: string) {
    const normalizedEmail = email.toLowerCase();

    const coachUser = await this.prisma.user.findUnique({
      where: { userId: coachUserId },
      select: {
        userId: true,
        email: true,
        firstName: true,
        lastName: true,
        language: true,
      },
    });

    if (!coachUser) {
      throw new NotFoundException('Coach not found');
    }

    if (coachUser.email.toLowerCase() === normalizedEmail) {
      throw new InvitationBadRequestException(
        'You cannot invite yourself',
        INVITE_ATHLETE_RESULT.SELF,
      );
    }

    // A demo athlete is the coach's already, and no one reads its address
    if (isDemoEmail(normalizedEmail)) {
      throw new InvitationBadRequestException(
        DEMO_ATHLETE_NOT_ALLOWED,
        INVITE_ATHLETE_RESULT.INVALID,
      );
    }

    // Check if user already exists
    const existingUser = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      // Check if athlete is already linked to this coach
      const athlete = await this.prisma.athlete.findUnique({
        where: { userId: existingUser.userId },
      });

      if (athlete) {
        const existingLink = await this.prisma.coachAthlete.findFirst({
          where: {
            athleteId: athlete.athleteId,
            userId: coachUserId,
          },
        });

        if (existingLink) {
          throw new InvitationConflictException(
            'This athlete is already linked to you',
            INVITE_ATHLETE_RESULT.ALREADY_LINKED,
          );
        }

        // Check if there's already a pending invitation for this email from this coach
        const existingInvitation =
          await this.prisma.athleteInvitation.findFirst({
            where: {
              email: normalizedEmail,
              userId: coachUserId,
              OR: OPEN_STATUSES,
            },
          });

        if (existingInvitation) {
          throw new InvitationConflictException(
            'An invitation has already been sent to this email',
            INVITE_ATHLETE_RESULT.ALREADY_INVITED,
          );
        }

        // Create invitation with PENDING status (user exists, needs to accept)
        const invitation = await this.prisma.athleteInvitation.create({
          data: {
            email: normalizedEmail,
            userId: coachUserId,
            status: InvitationStatus.PENDING,
          },
        });

        const invitationUrl = `${this.configService.get('APP_URL')}/dashboard/settings?tab=invitations`;

        // Send invitation email (athlete exists, needs to accept)
        this.eventEmitter.emit(
          SendEmailEvent.SLUG,
          new SendEmailEvent({
            type: 'athlete-invitation-existing',
            to: normalizedEmail,
            params: {
              coachName: `${coachUser.firstName} ${coachUser.lastName}`,
              url: invitationUrl,
            },
          }),
        );

        await this.analytics?.capture(coachUserId, 'athlete_invited');

        return invitation;
      }
    }

    // User doesn't exist or is not an athlete, create invitation with token for account creation
    // Check if there's already a pending invitation for this email from this coach
    const existingInvitation = await this.prisma.athleteInvitation.findFirst({
      where: {
        email: normalizedEmail,
        userId: coachUserId,
      },
    });

    if (existingInvitation) {
      if (!invitationExpired(existingInvitation, new Date())) {
        throw new InvitationConflictException(
          'An invitation has already been sent to this email',
          INVITE_ATHLETE_RESULT.ALREADY_INVITED,
        );
      } else {
        // Delete expired invitation
        await this.prisma.athleteInvitation.delete({
          where: {
            athleteInvitationId: existingInvitation.athleteInvitationId,
          },
        });
      }
    }

    const token = await this.generateInvitationToken();

    const invitation = await this.prisma.athleteInvitation.create({
      data: {
        email: normalizedEmail,
        token,
        userId: coachUserId,
        // status is null = auto-accept on account creation
        // Inviting again sends the invitation, not reminders they stopped
        remindersStoppedAt: existingInvitation?.remindersStoppedAt,
      },
    });

    const invitationUrl = `${this.configService.get('APP_URL')}/auth/create-account?invitation=${token}`;

    // Send invitation email (athlete doesn't exist, needs to create account)
    this.eventEmitter.emit(
      SendEmailEvent.SLUG,
      new SendEmailEvent({
        type: 'athlete-invitation',
        to: normalizedEmail,
        params: {
          coachName: `${coachUser.firstName} ${coachUser.lastName}`,
          url: invitationUrl,
        },
        // Used when the invitee has no account yet
        language: coachUser.language,
      }),
    );

    await this.analytics?.capture(coachUserId, 'athlete_invited');

    return invitation;
  }

  /**
   * Invites each address in turn and says what became of each. Sending is
   * the single invitation's, address by address; once one is refused for the
   * coach's limit, the rest are not tried.
   */
  async bulkCreateInvitations(
    coachUserId: number,
    emails: string[],
  ): Promise<InviteAthletesResponseDto> {
    const results: InviteAthletesResponseDto['results'] = [];
    let limitReached = false;

    for (const email of emails) {
      if (!isValidInvitationEmail(email)) {
        results.push({ email, result: INVITE_ATHLETE_RESULT.INVALID });
        continue;
      }
      if (limitReached) {
        results.push({
          email,
          result: INVITE_ATHLETE_RESULT.ATHLETE_LIMIT_REACHED,
        });
        continue;
      }
      try {
        await this.createInvitation(coachUserId, email);
        results.push({ email, result: INVITE_ATHLETE_RESULT.INVITED });
      } catch (error) {
        const result = invitationRefusalCode(error);
        if (result === INVITE_ATHLETE_RESULT.ATHLETE_LIMIT_REACHED) {
          limitReached = true;
        }
        if (result === INVITE_ATHLETE_RESULT.ERROR) {
          this.logger.error(
            `Bulk invitation to ${maskEmail(email)} by coach ${coachUserId} failed: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
        results.push({ email, result });
      }
    }

    const invited = results.filter(
      (r) => r.result === INVITE_ATHLETE_RESULT.INVITED,
    ).length;
    return { results, invited };
  }

  async verifyInvitationToken(token: string) {
    const invitation = await this.prisma.athleteInvitation.findUnique({
      where: { token },
      include: {
        user: {
          select: {
            userId: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    if (!invitation) {
      return null;
    }

    // Valid 7 days from its last email, the invitation or a reminder
    if (invitationExpired(invitation, new Date())) {
      await this.prisma.athleteInvitation.delete({
        where: {
          athleteInvitationId: invitation.athleteInvitationId,
        },
      });
      return null;
    }

    return invitation;
  }

  async consumeInvitation(token: string, athleteUserId: number) {
    const invitation = await this.verifyInvitationToken(token);

    if (!invitation) {
      throw new BadRequestException('Invalid or expired invitation token');
    }

    // Get athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: athleteUserId },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    // A coach without room left keeps the athlete's answer for later
    const room = await this.featureAccessService.hasRoomForAthlete(
      invitation.userId,
      athlete.athleteId,
    );

    // Spend the invitation and link the coach together: of two sign-ups
    // racing with one link, only the first gets in
    const tell = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.athleteInvitation.deleteMany({
        where: { athleteInvitationId: invitation.athleteInvitationId, token },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('Invalid or expired invitation token');
      }
      if (!room) return holdForCoach(tx, invitation.userId, athleteUserId);
      await linkCoachAndAthlete(
        tx,
        { athleteId: athlete.athleteId, userId: invitation.userId },
        'INVITED_BY_COACH',
      );
      await settleWaiting(tx, invitation.userId, athleteUserId);
      return false;
    });
    await this.linkedOrWaiting(room, tell, invitation.userId, athlete);
    return { waiting: !room };
  }

  /** After an athlete's answer: the link is made, or the coach is told */
  private async linkedOrWaiting(
    room: boolean,
    /** Whether the coach is yet to be told that this athlete waits */
    tell: boolean,
    coachUserId: number,
    athlete: { athleteId: number; userId: number },
  ) {
    if (room) {
      await this.reportLinked(coachUserId, athlete.athleteId);
      const joined = await athleteJoinedEmail(
        this.prisma,
        this.configService.get('APP_URL'),
        coachUserId,
        athlete.athleteId,
      );
      if (joined) this.eventEmitter.emit(SendEmailEvent.SLUG, joined);
      return;
    }
    if (!tell) return;
    this.eventEmitter.emit(
      SendEmailEvent.SLUG,
      await athleteWaitingEmail(
        this.prisma,
        this.configService.get('APP_URL'),
        coachUserId,
        athlete.userId,
      ),
    );
    await this.analytics?.capture(coachUserId, 'athlete_waiting_for_room', {
      invited_by: 'coach',
    });
  }

  async acceptInvitation(athleteUserId: number, invitationId: number) {
    const invitation = await this.prisma.athleteInvitation.findUnique({
      where: { athleteInvitationId: invitationId },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }

    // Verify the invitation is for this athlete's email
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: athleteUserId },
      include: { user: true },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    if (athlete.user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new BadRequestException('This invitation is not for you');
    }

    if (!isOpen(invitation.status)) {
      throw new BadRequestException('This invitation is no longer pending');
    }

    // A coach without room left keeps the athlete's answer for later
    const room = await this.featureAccessService.hasRoomForAthlete(
      invitation.userId,
      athlete.athleteId,
    );

    // Accept and link together: a double click links the coach once
    const tell = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.athleteInvitation.updateMany({
        where: {
          athleteInvitationId: invitation.athleteInvitationId,
          OR: OPEN_STATUSES,
        },
        data: { status: InvitationStatus.ACCEPTED },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('This invitation is no longer pending');
      }
      if (!room) return holdForCoach(tx, invitation.userId, athleteUserId);
      await linkCoachAndAthlete(
        tx,
        { athleteId: athlete.athleteId, userId: invitation.userId },
        'INVITED_BY_COACH',
      );
      await settleWaiting(tx, invitation.userId, athleteUserId);
      return false;
    });
    await this.linkedOrWaiting(room, tell, invitation.userId, athlete);
    return { waiting: !room };
  }

  async rejectInvitation(athleteUserId: number, invitationId: number) {
    const invitation = await this.prisma.athleteInvitation.findUnique({
      where: { athleteInvitationId: invitationId },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }

    // Verify the invitation is for this athlete's email
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: athleteUserId },
      include: { user: true },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    if (athlete.user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new BadRequestException('This invitation is not for you');
    }

    if (!isOpen(invitation.status)) {
      throw new BadRequestException('This invitation is no longer pending');
    }

    // Update invitation status to REJECTED
    await this.prisma.athleteInvitation.update({
      where: {
        athleteInvitationId: invitation.athleteInvitationId,
      },
      data: {
        status: InvitationStatus.REJECTED,
      },
    });
  }

  async getPendingInvitationsForAthlete(athleteUserId: number) {
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: athleteUserId },
      include: { user: true },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    return await this.prisma.athleteInvitation.findMany({
      where: {
        email: athlete.user.email.toLowerCase(),
        OR: OPEN_STATUSES,
      },
      include: {
        user: {
          select: {
            userId: true,
            firstName: true,
            lastName: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async getSentInvitationsForCoach(coachUserId: number) {
    return await this.prisma.athleteInvitation.findMany({
      where: {
        userId: coachUserId,
        OR: OPEN_STATUSES,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async cancelInvitation(coachUserId: number, invitationId: number) {
    const invitation = await this.prisma.athleteInvitation.findUnique({
      where: { athleteInvitationId: invitationId },
    });

    if (!invitation || invitation.userId !== coachUserId) {
      throw new NotFoundException('Invitation not found');
    }

    if (!isOpen(invitation.status)) {
      throw new BadRequestException(
        'This invitation can no longer be cancelled',
      );
    }

    await this.prisma.athleteInvitation.delete({
      where: { athleteInvitationId: invitationId },
    });
  }

  /**
   * Sends an open invitation's email again when the coach asks, a few days
   * after its last email at the earliest. It counts as one of the automatic
   * reminders and gives the link its seven days again.
   */
  async resendInvitation(
    coachUserId: number,
    invitationId: number,
    now = new Date(),
  ) {
    const invitation = await this.prisma.athleteInvitation.findUnique({
      where: { athleteInvitationId: invitationId },
      include: {
        user: { select: { firstName: true, lastName: true, language: true } },
      },
    });
    if (!invitation || invitation.userId !== coachUserId) {
      throw new NotFoundException('Invitation not found');
    }
    // Answered, or the invitee asked for no more emails about it
    if (!isOpen(invitation.status) || invitation.remindersStoppedAt) {
      throw new BadRequestException('This invitation cannot be sent again');
    }
    const tooSoon = () =>
      new HttpException(
        { message: 'Sent recently', code: INVITATION_RESENT_RECENTLY },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    if (invitationResendableAt(invitation) > now) throw tooSoon();
    // The claim settles a double click: one of the two finds the date moved
    const claimed = await this.prisma.athleteInvitation.updateMany({
      where: {
        athleteInvitationId: invitationId,
        remindedAt: invitation.remindedAt,
        OR: OPEN_STATUSES,
      },
      data: {
        remindedAt: now,
        reminderCount: Math.min(invitation.reminderCount + 1, 2),
      },
    });
    if (claimed.count !== 1) throw tooSoon();

    const appUrl = this.configService.get('APP_URL');
    const coachName = `${invitation.user.firstName} ${invitation.user.lastName}`;
    this.eventEmitter.emit(
      SendEmailEvent.SLUG,
      invitation.token
        ? new SendEmailEvent({
            type: 'athlete-invitation',
            to: invitation.email,
            params: {
              coachName,
              url: `${appUrl}/auth/create-account?invitation=${invitation.token}`,
            },
            language: invitation.user.language,
          })
        : new SendEmailEvent({
            type: 'athlete-invitation-existing',
            to: invitation.email,
            params: {
              coachName,
              url: `${appUrl}/dashboard/settings?tab=invitations`,
            },
          }),
    );
    return { remindedAt: now.toISOString() };
  }
}
