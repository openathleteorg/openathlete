import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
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
  INVITE_ATHLETE_RESULT,
  InviteAthletesResponseDto,
  isValidInvitationEmail,
} from '@openathlete/shared';

import { isDemoEmail } from 'src/common/utils/demo-athlete';
import { maskEmail } from 'src/common/utils/mask-email';
import { SendEmailEvent } from 'src/events';
import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { linkCoachAndAthlete } from 'src/modules/club/club-access';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription';

import {
  InvitationBadRequestException,
  InvitationConflictException,
  invitationRefusalCode,
} from './athlete-invitation.errors';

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
      // Check if invitation is still valid (7 days)
      const now = new Date();
      const invitationDate = new Date(existingInvitation.createdAt);
      const diff = now.getTime() - invitationDate.getTime();
      const sevenDays = 60 * 60 * 24 * 7 * 1000;

      if (diff < sevenDays) {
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

    // Check if invitation is still valid (7 days)
    const now = new Date();
    const invitationDate = new Date(invitation.createdAt);
    const diff = now.getTime() - invitationDate.getTime();
    const sevenDays = 60 * 60 * 24 * 7 * 1000;

    if (diff > sevenDays) {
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

    // Passes, starts the coach's trial at the free limit, or refuses
    await this.featureAccessService.assertCanAddAthlete(
      invitation.userId,
      athlete.athleteId,
    );

    // Spend the invitation and link the coach together: of two sign-ups
    // racing with one link, only the first gets in
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.athleteInvitation.deleteMany({
        where: { athleteInvitationId: invitation.athleteInvitationId, token },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('Invalid or expired invitation token');
      }
      await linkCoachAndAthlete(tx, {
        athleteId: athlete.athleteId,
        userId: invitation.userId,
      });
    });
    await this.reportLinked(invitation.userId, athlete.athleteId);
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

    // Passes, starts the coach's trial at the free limit, or refuses
    await this.featureAccessService.assertCanAddAthlete(
      invitation.userId,
      athlete.athleteId,
    );

    // Accept and link together: a double click links the coach once
    await this.prisma.$transaction(async (tx) => {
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
      await linkCoachAndAthlete(tx, {
        athleteId: athlete.athleteId,
        userId: invitation.userId,
      });
    });
    await this.reportLinked(invitation.userId, athlete.athleteId);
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
}
