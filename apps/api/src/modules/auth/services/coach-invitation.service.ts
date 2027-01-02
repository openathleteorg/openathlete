import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';

import { InvitationStatus } from '@openathlete/database';
import {
  ApiEnvSchemaType,
  BillingInterval,
  COACH_EMAIL_UNCONFIRMED,
  DEMO_ATHLETE_NOT_ALLOWED,
  FREE_PLAN_MAX_ATHLETES,
  Offer,
  tierPrices,
} from '@openathlete/shared';

import { isDemoEmail } from 'src/common/utils/demo-athlete';
import { CoachCapacityEvent, SendEmailEvent } from 'src/events';
import { AnalyticsService } from 'src/modules/analytics/analytics.service';
import { linkCoachAndAthlete } from 'src/modules/club/club-access';
import { emailTransportKind } from 'src/modules/notification/services/email-transport.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import {
  FeatureAccessService,
  isAthleteLimitReached,
} from 'src/modules/subscription';

import { coachDisplayName } from './coach-join-link.service';

/**
 * Whether the invitation is for this coach. One sent before the coach had
 * an account has no coachUserId: it names them by email until they answer.
 */
const isFor = (
  invitation: { coachUserId: number | null; email: string },
  coach: { userId: number; email: string },
) =>
  invitation.coachUserId === coach.userId ||
  (invitation.coachUserId === null &&
    invitation.email.toLowerCase() === coach.email.toLowerCase());

/** The token is for the emailed link alone, never for an API response */
const withoutToken = <T extends { token: string | null }>({
  token: _,
  ...invitation
}: T) => invitation;

@Injectable()
export class CoachInvitationService {
  private readonly logger = new Logger(CoachInvitationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private configService: ConfigService<ApiEnvSchemaType, true>,
    private eventEmitter: EventEmitter2,
    @Inject(forwardRef(() => FeatureAccessService))
    private featureAccessService: FeatureAccessService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  /**
   * Athletes who answered this coach while there was no room: now that a
   * plan gives rights, the oldest answers are accepted while room lasts.
   * The others stay as requests the coach can still accept.
   */
  @OnEvent(CoachCapacityEvent.SLUG, { async: true })
  async admitWaiting({ payload }: CoachCapacityEvent): Promise<void> {
    const waiting = await this.prisma.coachInvitation.findMany({
      where: {
        coachUserId: payload.userId,
        status: InvitationStatus.PENDING,
        awaitingCapacity: true,
      },
      orderBy: { createdAt: 'asc' },
      select: { coachInvitationId: true },
    });
    for (const { coachInvitationId } of waiting) {
      try {
        await this.acceptInvitation(payload.userId, coachInvitationId);
      } catch (error) {
        if (isAthleteLimitReached(error)) return;
        // Accepted meanwhile (Stripe tells twice), or the athlete left
        this.logger.warn(
          `Waiting athlete not admitted (request ${coachInvitationId}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private async reportLinked(coachUserId: number, athleteId: number) {
    await this.analytics?.capture(coachUserId, 'athlete_linked', {
      invited_by: 'athlete',
    });
    await this.analytics?.captureForAthlete(athleteId, 'coach_linked', {
      invited_by: 'athlete',
    });
  }

  async generateInvitationToken(): Promise<string> {
    return randomUUID();
  }

  async createInvitation(athleteUserId: number, email: string) {
    const normalizedEmail = email.toLowerCase();

    const athleteUser = await this.prisma.user.findUnique({
      where: { userId: athleteUserId },
      select: {
        userId: true,
        email: true,
        firstName: true,
        lastName: true,
        language: true,
      },
    });

    if (!athleteUser) {
      throw new NotFoundException('Athlete not found');
    }

    if (athleteUser.email.toLowerCase() === normalizedEmail) {
      throw new BadRequestException('You cannot invite yourself');
    }

    if (isDemoEmail(normalizedEmail)) {
      throw new BadRequestException({
        statusCode: 400,
        code: DEMO_ATHLETE_NOT_ALLOWED,
        message: 'A demo athlete coaches no one',
      });
    }

    // Check if user already exists
    const existingUser = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (existingUser) {
      // Check if coach is already linked to this athlete
      const athlete = await this.prisma.athlete.findUnique({
        where: { userId: athleteUserId },
      });

      if (!athlete) {
        throw new NotFoundException('Athlete not found');
      }

      const existingLink = await this.prisma.coachAthlete.findFirst({
        where: {
          athleteId: athlete.athleteId,
          userId: existingUser.userId,
        },
      });

      if (existingLink) {
        throw new ConflictException('This coach is already linked to you');
      }

      // Check if there's already a pending invitation for this email from this athlete
      const existingInvitation = await this.prisma.coachInvitation.findFirst({
        where: {
          email: normalizedEmail,
          athleteUserId: athleteUserId,
          status: InvitationStatus.PENDING,
        },
      });

      if (existingInvitation) {
        throw new ConflictException(
          'An invitation has already been sent to this email',
        );
      }

      // Create invitation with PENDING status (user exists, needs to accept)
      const token = await this.generateInvitationToken();
      const invitation = await this.prisma.coachInvitation.create({
        data: {
          email: normalizedEmail,
          token,
          athleteUserId: athleteUserId,
          coachUserId: existingUser.userId,
          status: InvitationStatus.PENDING,
        },
      });

      const invitationUrl = `${this.configService.get('APP_URL')}/dashboard/settings?tab=invitations&coach-invitation=${token}`;

      // Send invitation email (coach exists, needs to accept)
      this.eventEmitter.emit(
        SendEmailEvent.SLUG,
        new SendEmailEvent({
          type: 'coach-invitation-existing',
          to: normalizedEmail,
          params: {
            athleteName: `${athleteUser.firstName} ${athleteUser.lastName}`,
            url: invitationUrl,
            freeAthletes: this.billingEnabled() ? FREE_PLAN_MAX_ATHLETES : null,
          },
        }),
      );

      await this.analytics?.capture(athleteUserId, 'coach_invited');

      return withoutToken(invitation);
    } else {
      // User doesn't exist, create invitation with token for account creation
      // Check if there's already a pending invitation for this email from this athlete
      const existingInvitation = await this.prisma.coachInvitation.findFirst({
        where: {
          email: normalizedEmail,
          athleteUserId: athleteUserId,
          status: InvitationStatus.PENDING,
        },
      });

      if (existingInvitation) {
        // Check if invitation is still valid (7 days)
        const now = new Date();
        const invitationDate = new Date(existingInvitation.createdAt);
        const diff = now.getTime() - invitationDate.getTime();
        const sevenDays = 60 * 60 * 24 * 7 * 1000;

        if (diff < sevenDays) {
          throw new ConflictException(
            'An invitation has already been sent to this email',
          );
        } else {
          // Delete expired invitation
          await this.prisma.coachInvitation.delete({
            where: {
              coachInvitationId: existingInvitation.coachInvitationId,
            },
          });
        }
      }

      const token = await this.generateInvitationToken();

      const invitation = await this.prisma.coachInvitation.create({
        data: {
          email: normalizedEmail,
          token,
          athleteUserId: athleteUserId,
          status: InvitationStatus.PENDING,
        },
      });

      const invitationUrl = `${this.configService.get('APP_URL')}/auth/create-account?coach-invitation=${token}`;

      // Send invitation email (coach doesn't exist, needs to create account)
      this.eventEmitter.emit(
        SendEmailEvent.SLUG,
        new SendEmailEvent({
          type: 'coach-invitation-new',
          to: normalizedEmail,
          params: {
            athleteName: `${athleteUser.firstName} ${athleteUser.lastName}`,
            url: invitationUrl,
            pricing: this.billingEnabled()
              ? {
                  freeAthletes: FREE_PLAN_MAX_ATHLETES,
                  monthFromCents:
                    tierPrices(Offer.COACH, BillingInterval.MONTH)[0] ?? 0,
                }
              : null,
            migrationHelp: Boolean(
              this.configService.get('MIGRATION_HELP_NOTIFY_EMAIL'),
            ),
            hosted: Boolean(this.configService.get('EMAIL_SIGNATURE')),
          },
          // Used when the invitee has no account yet
          language: athleteUser.language,
        }),
      );

      await this.analytics?.capture(athleteUserId, 'coach_invited');

      return withoutToken(invitation);
    }
  }

  private billingEnabled() {
    return Boolean(this.configService.get('STRIPE_SECRET_KEY'));
  }

  async verifyInvitationToken(token: string) {
    const invitation = await this.prisma.coachInvitation.findUnique({
      where: { token },
      include: {
        athleteUser: {
          select: {
            userId: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });

    // A link works once: an accepted or refused invitation is spent
    if (!invitation || invitation.status !== InvitationStatus.PENDING) {
      return null;
    }

    // Check if invitation is still valid (7 days)
    const now = new Date();
    const invitationDate = new Date(invitation.createdAt);
    const diff = now.getTime() - invitationDate.getTime();
    const sevenDays = 60 * 60 * 24 * 7 * 1000;

    if (diff > sevenDays) {
      await this.prisma.coachInvitation.delete({
        where: {
          coachInvitationId: invitation.coachInvitationId,
        },
      });
      return null;
    }

    return invitation;
  }

  async consumeInvitation(token: string, coachUserId: number) {
    const invitation = await this.verifyInvitationToken(token);

    if (!invitation) {
      throw new BadRequestException('Invalid or expired invitation token');
    }

    // Get athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: invitation.athleteUserId },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    // Passes or refuses: the coach is the one adding
    await this.featureAccessService.assertCanAddAthlete(
      coachUserId,
      athlete.athleteId,
    );

    // Claim the invitation and link the coach together: of two sign-ups
    // racing with one link, only the first gets in
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.coachInvitation.updateMany({
        where: {
          coachInvitationId: invitation.coachInvitationId,
          token,
          status: InvitationStatus.PENDING,
        },
        data: {
          status: InvitationStatus.ACCEPTED,
          coachUserId: coachUserId,
          token: null,
        },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('Invalid or expired invitation token');
      }
      await linkCoachAndAthlete(
        tx,
        { athleteId: athlete.athleteId, userId: coachUserId },
        'INVITED_BY_ATHLETE',
      );
    });
    await this.reportLinked(coachUserId, athlete.athleteId);
  }

  private async coach(coachUserId: number) {
    const coach = await this.prisma.user.findUnique({
      where: { userId: coachUserId },
      select: { userId: true, email: true, emailVerifiedAt: true },
    });
    if (!coach) throw new NotFoundException('User not found');
    return coach;
  }

  /**
   * An invitation names its coach by address, so the account answering it
   * has proven it reads that mailbox. Not for an athlete who answered the
   * coach's own link, nor where nothing can carry an email.
   */
  private mayAnswer(
    invitation: { awaitingCapacity: boolean },
    coach: { emailVerifiedAt: Date | null },
  ) {
    return (
      invitation.awaitingCapacity ||
      Boolean(coach.emailVerifiedAt) ||
      !emailTransportKind((key) => this.configService.get(key))
    );
  }

  /** The signed-in coach opened the link of an invitation email */
  async confirmEmail(coachUserId: number, token: string) {
    const invitation = await this.prisma.coachInvitation.findUnique({
      where: { token },
      select: { coachUserId: true, email: true, status: true },
    });
    const coach = await this.coach(coachUserId);
    if (
      !invitation ||
      invitation.status !== InvitationStatus.PENDING ||
      !isFor(invitation, coach) ||
      invitation.email.toLowerCase() !== coach.email.toLowerCase()
    ) {
      throw new NotFoundException('Invitation not found');
    }
    if (coach.emailVerifiedAt) return;
    await this.prisma.user.update({
      where: { userId: coachUserId },
      data: { emailVerifiedAt: new Date() },
    });
  }

  async acceptInvitation(coachUserId: number, invitationId: number) {
    const invitation = await this.prisma.coachInvitation.findUnique({
      where: { coachInvitationId: invitationId },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }

    const coach = await this.coach(coachUserId);
    if (!isFor(invitation, coach)) {
      throw new BadRequestException('This invitation is not for you');
    }
    if (!this.mayAnswer(invitation, coach)) {
      throw new ForbiddenException({
        statusCode: 403,
        code: COACH_EMAIL_UNCONFIRMED,
        message: 'Confirm your email address to answer this invitation',
      });
    }

    if (invitation.status !== InvitationStatus.PENDING) {
      throw new BadRequestException('This invitation is no longer pending');
    }

    // Get athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: invitation.athleteUserId },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    // Passes or refuses: the coach is the one adding
    await this.featureAccessService.assertCanAddAthlete(
      coachUserId,
      athlete.athleteId,
    );

    // Accept and link together: a double click links the coach once
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.coachInvitation.updateMany({
        where: {
          coachInvitationId: invitation.coachInvitationId,
          status: InvitationStatus.PENDING,
        },
        data: { status: InvitationStatus.ACCEPTED, coachUserId },
      });
      if (claimed.count !== 1) {
        throw new BadRequestException('This invitation is no longer pending');
      }
      await linkCoachAndAthlete(
        tx,
        { athleteId: athlete.athleteId, userId: coachUserId },
        'INVITED_BY_ATHLETE',
      );
    });
    await this.reportLinked(coachUserId, athlete.athleteId);
  }

  async rejectInvitation(coachUserId: number, invitationId: number) {
    const invitation = await this.prisma.coachInvitation.findUnique({
      where: { coachInvitationId: invitationId },
    });

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }

    const coach = await this.coach(coachUserId);
    if (!isFor(invitation, coach) || !this.mayAnswer(invitation, coach)) {
      throw new BadRequestException('This invitation is not for you');
    }

    if (invitation.status !== InvitationStatus.PENDING) {
      throw new BadRequestException('This invitation is no longer pending');
    }

    // Update invitation status to REJECTED
    await this.prisma.coachInvitation.update({
      where: {
        coachInvitationId: invitation.coachInvitationId,
      },
      data: {
        status: InvitationStatus.REJECTED,
        coachUserId,
      },
    });
  }

  async getPendingInvitationsForCoach(coachUserId: number) {
    const coach = await this.coach(coachUserId);
    const invitations = await this.prisma.coachInvitation.findMany({
      where: {
        status: InvitationStatus.PENDING,
        OR: [
          { coachUserId },
          { coachUserId: null, email: coach.email.toLowerCase() },
        ],
      },
      include: {
        athleteUser: {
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
    // Who invites is for the person who reads the mailbox
    return invitations.map((invitation) =>
      this.mayAnswer(invitation, coach)
        ? { ...withoutToken(invitation), emailUnconfirmed: false }
        : {
            ...withoutToken(invitation),
            athleteUserId: 0,
            // Empty rather than absent: installed apps read the name
            athleteUser: { userId: 0, firstName: '', lastName: '', email: '' },
            emailUnconfirmed: true,
          },
    );
  }

  async getSentInvitationsForAthlete(athleteUserId: number) {
    const invitations = await this.prisma.coachInvitation.findMany({
      where: {
        athleteUserId: athleteUserId,
        status: InvitationStatus.PENDING,
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: { coachUser: { select: { firstName: true, lastName: true } } },
    });
    // An answer kept for a coach without room was not written by the
    // athlete: a join link shows the coach's name, never their address
    return invitations.map(({ coachUser, token: _, ...invitation }) =>
      invitation.awaitingCapacity && coachUser
        ? {
            ...invitation,
            email: coachDisplayName(coachUser.firstName, coachUser.lastName),
          }
        : invitation,
    );
  }

  async cancelInvitationByAthlete(athleteUserId: number, invitationId: number) {
    const invitation = await this.prisma.coachInvitation.findUnique({
      where: { coachInvitationId: invitationId },
    });

    if (!invitation || invitation.athleteUserId !== athleteUserId) {
      throw new NotFoundException('Invitation not found');
    }

    if (invitation.status !== InvitationStatus.PENDING) {
      throw new BadRequestException(
        'This invitation can no longer be cancelled',
      );
    }

    await this.prisma.coachInvitation.delete({
      where: { coachInvitationId: invitationId },
    });
  }
}
