import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';

import {
  Gender,
  MetricType,
  Prisma,
  SportType,
  TokenType,
  UserRole,
} from '@openathlete/database';
import {
  ApiEnvSchemaType,
  CompleteOnboardingDto,
  CreateAccountDto,
  PasswordResetDto,
  PasswordResetRequestDto,
  SignupAttribution,
  TARGET_RACE_PRESETS,
  TargetRaceDto,
  UpdateAccountDto,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';
import { defaultHeartrateZones } from 'src/common/constants/training-zones.constant';
import { peppersOf } from 'src/common/security/peppers';
import { maskEmail } from 'src/common/utils/mask-email';
import { zonedInstant } from 'src/common/utils/time-zone';
import { HeartRateProfileChangedEvent, SendEmailEvent } from 'src/events';
import {
  AnalyticsService,
  stableUuid,
} from 'src/modules/analytics/analytics.service';
import { opensAClub } from 'src/modules/club/club-join-token';
import { emailTransportKind } from 'src/modules/notification/services/email-transport.service';
import { ResendContactsService } from 'src/modules/notification/services/resend-contacts.service';
import {
  PrismaService,
  UserRow,
} from 'src/modules/prisma/services/prisma.service';

import { AuthUser } from '../decorators/user.decorator';
import { passwordResetUrl } from '../helpers/password-reset-url';
import { AccountDeletionService } from './account-deletion.service';
import { AthleteInvitationService } from './athlete-invitation.service';
import { CoachInvitationService } from './coach-invitation.service';
import { TokenService } from './token.service';

const NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class UserService {
  private readonly logger = new Logger();
  /** The current pepper first */
  private readonly peppers: (Buffer | undefined)[];

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<ApiEnvSchemaType, true>,
    private eventEmitter: EventEmitter2,
    private tokenService: TokenService,
    private invitationService: AthleteInvitationService,
    private coachInvitationService: CoachInvitationService,
    private readonly accountDeletionService: AccountDeletionService,
    @Optional() private readonly analytics?: AnalyticsService,
    @Optional() private readonly resendContacts?: ResendContactsService,
  ) {
    const peppers = peppersOf(this.configService);
    this.peppers = peppers.length
      ? peppers.map((pepper) => Buffer.from(pepper))
      : [undefined];
  }

  /**
   * The browser sends the banner's choice, which server-side events follow.
   * Signing up precedes it, so a new account is reported here: this covers
   * every way of signing up, dated from the account.
   */
  async setAnalyticsConsent(userId: number, granted: boolean): Promise<void> {
    const before = await this.prisma.user.findUniqueOrThrow({
      where: { userId },
      select: { analyticsConsentAt: true, createdAt: true },
    });
    if (Boolean(before.analyticsConsentAt) === granted) return;

    await this.prisma.user.update({
      where: { userId },
      data: { analyticsConsentAt: granted ? new Date() : null },
    });
    if (granted && Date.now() - before.createdAt.getTime() < NEW_ACCOUNT_MS) {
      this.analytics?.send(
        userId,
        'account_created',
        {},
        {
          timestamp: before.createdAt,
          uuid: stableUuid(`account_created:${userId}`),
        },
      );
    }
  }

  /**
   * Records where a new user came from. Only once, before the onboarding is
   * done: a later visit with other campaign parameters keeps the first one.
   */
  async recordSignupAttribution(
    userId: number,
    { inviter, ...attribution }: SignupAttribution,
  ): Promise<void> {
    // An unknown or own code is ignored: the link only says who shared it
    const referrer = inviter
      ? await this.prisma.user.findUnique({
          where: { referralCode: inviter },
          select: { userId: true },
        })
      : null;
    const referredById =
      referrer && referrer.userId !== userId ? referrer.userId : undefined;
    if (Object.keys(attribution).length === 0 && !referredById) return;
    await this.prisma.user.updateMany({
      where: {
        userId,
        onboardingCompleted: false,
        signupAttribution: { equals: Prisma.DbNull },
      },
      data: {
        signupAttribution: attribution,
        ...(referredById && { referredById, acquisitionSource: 'REFERRAL' }),
      },
    });
  }

  /** The code of the user's partner invitation link, created on first use */
  async getOrCreateReferralCode(userId: number): Promise<string> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const { referralCode } = await this.prisma.user.findUniqueOrThrow({
        where: { userId },
        select: { referralCode: true },
      });
      if (referralCode) return referralCode;
      try {
        // Conditional: of two first requests at once, both get the same code
        await this.prisma.user.updateMany({
          where: { userId, referralCode: null },
          data: { referralCode: randomBytes(9).toString('base64url') },
        });
      } catch (error) {
        // Another user's code, astronomically unlikely: draw again
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== 'P2002'
        ) {
          throw error;
        }
      }
    }
    throw new ConflictException('Could not create the invitation link');
  }

  async findOneOrFail(where: Prisma.UserWhereInput): Promise<UserRow> {
    return this.prisma.user.findFirstOrThrow({ where });
  }

  async findOne(where: Prisma.UserWhereInput): Promise<UserRow | null> {
    return this.prisma.user.findFirst({ where });
  }

  async exists(where: Prisma.UserWhereInput): Promise<boolean> {
    return this.prisma.user.findFirst({ where }).then((user) => !!user);
  }

  public hashPassword = async (plainPassword: string) =>
    await argon2.hash(plainPassword, {
      secret: this.peppers[0],
    });

  public getMe = async (user: AuthUser) => {
    return await this.prisma.user.findUniqueOrThrow({
      where: { userId: user.userId },
      select: {
        userId: true,
        email: true,
        firstName: true,
        lastName: true,
        gender: true,
        roles: true,
        // What the account said it is: the app opens a coach on its athletes
        onboardingRoles: true,
        onboardingCompleted: true,
        language: true,
        timeZone: true,
        trainingReminders: true,
        calendarDisplay: true,
        accentTheme: true,
        coachDashboard: true,
        hiddenActivityTracks: true,
        activityLayout: true,
        supportReminderDismissedAt: true,
        supportReminderDismissCount: true,
        supporterNudgeSeenAt: true,
        yearReviewSeenAt: true,
        inviteCardDismissedAt: true,
        emailTips: true,
        emailRecap: true,
        emailQuestionnaires: true,
        emailWeekly: true,
        emailCoachWeekly: true,
        emailNewsConsentAt: true,
        acquisitionSource: true,
        practicedSports: true,
        trainingGoal: true,
        weeklyTrainingHours: true,
        coachTeamSize: true,
        coachCurrentTool: true,
        createdAt: true,
        unitSystem: true,
      },
    });
  };

  public updateLanguage = async (user: AuthUser, language: Language) => {
    await this.prisma.user.update({
      where: { userId: user.userId },
      data: { language },
    });
    return { success: true };
  };

  public updatePushToken = async (user: AuthUser, pushToken: string) => {
    // A device notifies the account signed in on it, not the one before
    await this.prisma.user.updateMany({
      where: { pushToken, userId: { not: user.userId } },
      data: { pushToken: null },
    });
    const currentUser = await this.prisma.user.findUnique({
      where: { userId: user.userId },
      select: { pushToken: true },
    });

    if (currentUser?.pushToken !== pushToken) {
      await this.prisma.user.update({
        where: { userId: user.userId },
        data: { pushToken: pushToken },
      });
      this.logger.log(`Updated push token for user ${user.userId}`);
    }

    return { success: true };
  };

  /** Signed out of a device: another one registered since keeps its token */
  public removePushToken = async (user: AuthUser, pushToken: string) => {
    await this.prisma.user.updateMany({
      where: { userId: user.userId, pushToken },
      data: { pushToken: null },
    });
    return { success: true };
  };

  /**
   * Applies SIGNUP_MODE to a new account, by password or by a provider that
   * follows it (Google or Apple through Firebase). OIDC accounts
   * auto-provisioned with OIDC_AUTO_PROVISION skip this check. The first
   * account of an instance is always allowed: it is its administrator's.
   */
  private async assertSignupAllowed(
    invitationToken?: string,
    coachInvitationToken?: string,
    clubJoinToken?: string,
  ) {
    const mode = this.configService.get('SIGNUP_MODE') ?? 'open';
    if (mode === 'open') return;
    if ((await this.prisma.user.count()) === 0) return;
    if (mode === 'invite') {
      const invited =
        (invitationToken &&
          (await this.invitationService.verifyInvitationToken(
            invitationToken,
          ))) ||
        (coachInvitationToken &&
          (await this.coachInvitationService.verifyInvitationToken(
            coachInvitationToken,
          ))) ||
        // A club's link or personal invitation: the club is joined once
        // signed in, as on an open instance
        (clubJoinToken && (await opensAClub(this.prisma, clubJoinToken)));
      if (invited) return;
      throw new ForbiddenException('SIGNUP_INVITE_ONLY');
    }
    throw new ForbiddenException('SIGNUP_CLOSED');
  }

  /**
   * An invitation link must be valid before an account is created with it,
   * and a password sign-up must use the address it was sent to. Google and
   * Apple set the address themselves (Apple may hide it behind a relay).
   */
  private async assertInvitationsUsable(
    email: string,
    tokens: { invitationToken?: string; coachInvitationToken?: string },
    emailFromProvider: boolean,
  ) {
    const invitations = await Promise.all([
      tokens.invitationToken &&
        this.invitationService.verifyInvitationToken(tokens.invitationToken),
      tokens.coachInvitationToken &&
        this.coachInvitationService.verifyInvitationToken(
          tokens.coachInvitationToken,
        ),
    ]);
    for (const [index, token] of [
      tokens.invitationToken,
      tokens.coachInvitationToken,
    ].entries()) {
      if (!token) continue;
      const invitation = invitations[index];
      if (!invitation) {
        throw new BadRequestException('Invalid or expired invitation token');
      }
      if (!emailFromProvider && invitation.email.toLowerCase() !== email) {
        throw new BadRequestException('INVITATION_EMAIL_MISMATCH');
      }
    }
  }

  public createAccount = async (
    {
      email,
      password,
      firstName,
      lastName,
      invitationToken,
      coachInvitationToken,
      clubJoinToken,
      language,
      emailNews,
      unitSystem,
    }: CreateAccountDto,
    {
      emailFromProvider = false,
      autoProvision = false,
    }: { emailFromProvider?: boolean; autoProvision?: boolean } = {},
  ) => {
    // OIDC_AUTO_PROVISION: the OpenID Connect provider already decides who may
    // sign in, so a first sign-in creates the account whatever SIGNUP_MODE.
    // Invitation links keep working as on every other sign-up path.
    const normalizedEmail = email.toLowerCase();
    if (!autoProvision) {
      await this.assertSignupAllowed(
        invitationToken,
        coachInvitationToken,
        clubJoinToken,
      );
    }
    await this.assertInvitationsUsable(
      normalizedEmail,
      { invitationToken, coachInvitationToken },
      emailFromProvider,
    );
    const hashedPassword = await this.hashPassword(password);

    if (!hashedPassword) {
      throw new BadRequestException('Failed to hash password');
    }

    const userExists = await this.exists({ email: normalizedEmail });

    if (userExists) {
      throw new ConflictException('User already exists');
    }

    const created = await this.prisma.user
      .create({
        data: {
          email: normalizedEmail,
          password: hashedPassword,
          // The provider vouches for the address; a coach invitation's token
          // is only ever in the email sent to it
          emailVerifiedAt:
            emailFromProvider || coachInvitationToken ? new Date() : null,
          firstName: firstName,
          lastName: lastName,
          // The language the app was shown in; absent, the column's default
          language,
          // Ticked by the person on the form, never by default
          emailNewsConsentAt: emailNews ? new Date() : null,
          unitSystem,
          roles: [UserRole.ATHLETE, UserRole.COACH],
          athlete: {
            create: {
              trainingZones: { create: defaultHeartrateZones() },
            },
          },
        },
        select: {
          userId: true,
        },
      })
      .catch((error: unknown) => {
        // Two sign-ups for the same email at once (double submit, OAuth
        // callbacks) both pass the check above; the database decides
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException('User already exists');
        }
        throw error;
      });

    if (invitationToken) {
      await this.invitationService.consumeInvitation(
        invitationToken,
        created.userId,
      );
    }

    if (coachInvitationToken) {
      await this.coachInvitationService.consumeInvitation(
        coachInvitationToken,
        created.userId,
      );
    }

    // Opt-in: a self-hosted instance must not tell anyone about its users
    const notificationEmail = this.configService.get(
      'SIGNUP_NOTIFICATION_EMAIL',
    );
    if (notificationEmail) {
      this.eventEmitter.emit(
        SendEmailEvent.SLUG,
        new SendEmailEvent({
          type: 'signup-notification',
          to: notificationEmail,
          params: {
            email: normalizedEmail,
            firstName,
            lastName,
          },
        }),
      );
    }

    // Ticked on the sign-up form: the person joins the news contacts
    // Not awaited: a slow Resend must never hold up the request (sync never throws)
    if (emailNews) void this.resendContacts?.sync(created.userId);

    return created;
  };

  public updateAccount = async (user: AuthUser, data: UpdateAccountDto) => {
    const before =
      data.emailWeekly === false || data.timeZone
        ? await this.prisma.user.findUnique({
            where: { userId: user.userId },
            select: { emailWeekly: true, timeZone: true },
          })
        : null;
    const updated = await this.prisma.user.update({
      where: { userId: user.userId },
      data: {
        firstName: data.firstName,
        lastName: data.lastName,
        gender: data.gender,
        timeZone: data.timeZone,
        trainingReminders: data.trainingReminders,
        calendarDisplay: data.calendarDisplay,
        accentTheme: data.accentTheme,
        coachDashboard: data.coachDashboard,
        hiddenActivityTracks: data.hiddenActivityTracks,
        activityLayout: data.activityLayout,
        supportReminderDismissedAt: data.supportReminderDismissed
          ? new Date()
          : undefined,
        supportReminderDismissCount: data.supportReminderDismissed
          ? { increment: 1 }
          : undefined,
        supporterNudgeSeenAt: data.supporterNudgeSeen ? new Date() : undefined,
        supportCampaignDismissedAt: data.supportCampaignDismissed
          ? new Date()
          : undefined,
        supporterValueCardAt: data.supporterValueCardDismissed
          ? new Date()
          : undefined,
        supportLetterSeenAt: data.supportLetterSeen ? new Date() : undefined,
        yearReviewSeenAt: data.yearReviewSeen ? new Date() : undefined,
        inviteCardDismissedAt: data.inviteCardDismissed
          ? new Date()
          : undefined,
        emailTips: data.emailTips,
        emailRecap: data.emailRecap,
        emailQuestionnaires: data.emailQuestionnaires,
        emailWeekly: data.emailWeekly,
        emailCoachWeekly: data.emailCoachWeekly,
        practicedSports: data.practicedSports as SportType[] | undefined,
        trainingGoal: data.trainingGoal,
        weeklyTrainingHours: data.weeklyTrainingHours,
        coachTeamSize: data.coachTeamSize,
        emailNewsConsentAt:
          data.emailNews === undefined
            ? undefined
            : data.emailNews
              ? new Date()
              : null,
        unitSystem: data.unitSystem,
      },
      select: {
        firstName: true,
        lastName: true,
        gender: true,
        timeZone: true,
        trainingReminders: true,
        calendarDisplay: true,
        accentTheme: true,
        coachDashboard: true,
        hiddenActivityTracks: true,
        activityLayout: true,
        supportReminderDismissedAt: true,
        supportReminderDismissCount: true,
        supporterNudgeSeenAt: true,
        yearReviewSeenAt: true,
        inviteCardDismissedAt: true,
        emailTips: true,
        emailRecap: true,
        emailQuestionnaires: true,
        emailWeekly: true,
        emailCoachWeekly: true,
        emailNewsConsentAt: true,
        practicedSports: true,
        trainingGoal: true,
        weeklyTrainingHours: true,
        coachTeamSize: true,
        unitSystem: true,
      },
    });
    if (data.timeZone && data.timeZone !== before?.timeZone) {
      // The activities move to their day in the new zone: their load follows,
      // as activityDayStart dates it
      try {
        await this.prisma.$executeRaw`
          UPDATE training_load_entry t
          SET date = (e.start_date AT TIME ZONE 'UTC' AT TIME ZONE ${data.timeZone})::date,
              updated_at = now()
          FROM event_activity a
          JOIN event e ON e.event_id = a.event_id
          JOIN athlete ON athlete.athlete_id = e.athlete_id
          WHERE t.activity_id = a.event_activity_id
            AND athlete.user_id = ${user.userId}
            AND t.date <> (e.start_date AT TIME ZONE 'UTC' AT TIME ZONE ${data.timeZone})::date`;
      } catch (error) {
        // A zone PostgreSQL does not know: the account is saved all the same
        this.logger.warn(
          `Training load of user ${user.userId} not moved to ${data.timeZone}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (data.emailWeekly === false && before?.emailWeekly) {
      await this.analytics?.capture(user.userId, 'weekly_email_unsubscribed', {
        from: 'settings',
      });
    }
    if (data.emailNews !== undefined) {
      void this.resendContacts?.sync(user.userId);
    }
    return updated;
  };

  async comparePasswords(
    params: { pass_string: string; pass_hash: string },
    options?: { email?: string },
  ) {
    const { pass_string, pass_hash } = params || {};
    const { email } = options || {};

    let pepper = -1;
    for (const [index, secret] of this.peppers.entries()) {
      if (await argon2.verify(pass_hash, pass_string, { secret })) {
        pepper = index;
        break;
      }
    }
    if (pepper < 0) {
      this.logger.log(
        `Invalid credentials for user${email ? ` ${maskEmail(email)}` : ''}`,
      );
      throw new UnauthorizedException();
    }

    if (pepper > 0) {
      // Hashed with the previous pepper: the next sign-in no longer needs it
      await this.prisma.user.updateMany({
        where: { password: pass_hash },
        data: { password: await this.hashPassword(pass_string) },
      });
    }
  }

  public passwordResetRequest = async (body: PasswordResetRequestDto) => {
    const user = await this.findOne({ email: body.email });
    if (!user) {
      // Answer exactly as for an existing account so this endpoint cannot
      // be used to find out which emails are registered
      this.logger.log(
        `Password reset requested for unknown email ${maskEmail(body.email)}`,
      );
      return;
    }

    const token = await this.tokenService.createToken(
      { userId: user.userId },
      TokenType.PASSWORD_RESET,
    );
    const url = passwordResetUrl(
      this.configService.get('APP_URL'),
      token.token,
    );

    if (!emailTransportKind((key) => this.configService.get(key))) {
      // Nothing can carry the link to the user: the instance administrator
      // reads it here and passes it on
      this.logger.warn(
        `Email is not configured. Password reset link for ${maskEmail(body.email)}, valid 15 minutes: ${url}`,
      );
      return;
    }

    this.eventEmitter.emit(
      SendEmailEvent.SLUG,
      new SendEmailEvent({
        type: 'password-reset',
        to: body.email,
        params: { url },
      }),
    );
  };

  public passwordReset = async (body: PasswordResetDto) => {
    // A reset link works once
    const user = await this.tokenService.consumeToken(
      body.token,
      TokenType.PASSWORD_RESET,
    );

    if (!user) {
      this.logger.log('Password reset token not found, expired or used');
      throw new UnauthorizedException();
    }

    await this.replacePassword(user.userId, body.password);
  };

  /**
   * Sets a password for someone who proved they read the mailbox, and closes
   * every other way into the account: sessions, AI assistants, calendar
   * subscription, push device and pending links.
   */
  private async replacePassword(userId: number, password: string) {
    const hashedPassword = await this.hashPassword(password);
    if (!hashedPassword) {
      throw new BadRequestException('Failed to hash password');
    }
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { userId },
        data: {
          password: hashedPassword,
          passwordChangedAt: now,
          emailVerifiedAt: now,
          pushToken: null,
        },
      }),
      this.prisma.athlete.updateMany({
        where: { userId },
        data: { calendarFeedToken: null },
      }),
      this.prisma.mcpGrant.deleteMany({ where: { userId } }),
      this.prisma.oAuthAuthorizationCode.deleteMany({ where: { userId } }),
      this.prisma.token.deleteMany({ where: { userId } }),
    ]);
  }

  /**
   * A provider vouched for the address of an account nobody had proven yet.
   * Whoever opened it with a password may be someone else: unless the
   * account came from that provider, their access ends here.
   */
  async confirmEmailByProvider(
    userId: number,
    { keepAccess }: { keepAccess: boolean },
  ): Promise<void> {
    if (!keepAccess) {
      await this.replacePassword(userId, randomBytes(32).toString('base64url'));
      return;
    }
    await this.prisma.user.update({
      where: { userId },
      data: { emailVerifiedAt: new Date() },
    });
  }

  public completeOnboarding = async (
    user: AuthUser,
    data: CompleteOnboardingDto,
  ) => {
    // Metrics are stored by day, in UTC
    const now = new Date();
    const today = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );

    const { onboardingCompleted: alreadyOnboarded } =
      await this.prisma.user.findUniqueOrThrow({
        where: { userId: user.userId },
        select: { onboardingCompleted: true },
      });

    const updated = await this.prisma.user.update({
      where: { userId: user.userId },
      data: {
        gender: data.gender as Gender | undefined,
        acquisitionSource: data.acquisitionSource,
        practicedSports: data.practicedSports as SportType[] | undefined,
        trainingGoal: data.trainingGoal,
        weeklyTrainingHours: data.weeklyTrainingHours,
        coachTeamSize: data.coachTeamSize,
        coachCurrentTool: data.coachCurrentTool,
        onboardingPlatform: data.platform,
        onboardingRoles: data.roles as UserRole[],
        onboardingCompleted: true,
      },
      select: { timeZone: true, email: true, firstName: true },
    });

    // The welcome waits for the role: a coach who does not train has no
    // watch to connect, their first step is to invite. Once per account
    if (!alreadyOnboarded) {
      const appUrl = this.configService.get('APP_URL');
      this.eventEmitter.emit(
        SendEmailEvent.SLUG,
        new SendEmailEvent({
          type: 'welcome',
          to: updated.email,
          params: {
            name: updated.firstName,
            connections_url: `${appUrl}/dashboard/settings?tab=connectors`,
            ...(!data.roles.includes('ATHLETE') && {
              invite_url: `${appUrl}/dashboard/coach?open=invite&source=welcome_email`,
            }),
            signature: this.configService.get('EMAIL_SIGNATURE') || undefined,
          },
        }),
      );
    }

    // Few enough for the team to write to each coach who brings more than five
    // athletes; the inbox that takes their migration requests. Opt-in: a
    // self-hosted instance must not tell anyone about its users
    const notificationEmail = this.configService.get(
      'MIGRATION_HELP_NOTIFY_EMAIL',
    );
    const teamSize = data.coachTeamSize;
    if (
      notificationEmail &&
      data.roles.includes('COACH') &&
      teamSize &&
      teamSize !== 'STARTING' &&
      teamSize !== 'FROM_1_TO_5'
    ) {
      this.eventEmitter.emit(
        SendEmailEvent.SLUG,
        new SendEmailEvent({
          type: 'coach-signup-notification',
          to: notificationEmail,
          replyTo: updated.email,
          params: {
            email: updated.email,
            firstName: updated.firstName,
            teamSize,
            tool: data.coachCurrentTool,
            source: data.acquisitionSource,
            timeZone: updated.timeZone ?? undefined,
          },
        }),
      );
    }

    // Get athlete record
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: user.userId },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete record not found');
    }

    // Create metrics if provided
    const metricsToCreate: Array<{
      type: MetricType;
      date: Date;
      value: number;
    }> = [];

    if (data.weight) {
      metricsToCreate.push({
        type: 'WEIGHT',
        date: today,
        value: data.weight,
      });
    }

    if (data.height) {
      metricsToCreate.push({
        type: 'HEIGHT',
        date: today,
        value: data.height,
      });
    }

    if (data.hrMax) {
      metricsToCreate.push({
        type: 'HR_MAX',
        date: today,
        value: data.hrMax,
      });
    }

    if (data.hrRest) {
      metricsToCreate.push({
        type: 'HR_REST',
        date: today,
        value: data.hrRest,
      });
    }

    // Create metrics (upsert to avoid duplicates)
    for (const metric of metricsToCreate) {
      await this.prisma.athleteMetric.upsert({
        where: {
          athleteId_type_date: {
            athleteId: athlete.athleteId,
            type: metric.type,
            date: metric.date,
          },
        },
        create: {
          athleteId: athlete.athleteId,
          type: metric.type,
          date: metric.date,
          value: metric.value,
        },
        update: {
          value: metric.value,
          source: null,
        },
      });
    }
    // A watch connected before onboarding may already have brought activities
    if (data.hrMax || data.hrRest) {
      this.eventEmitter.emit(
        HeartRateProfileChangedEvent.SLUG,
        new HeartRateProfileChangedEvent({ athleteId: athlete.athleteId }),
      );
    }

    if (data.targetRace && data.roles.includes('ATHLETE')) {
      await this.createTargetRace(
        user.userId,
        athlete.athleteId,
        data.targetRace,
        updated.timeZone ?? 'UTC',
      );
    }

    // Invite coach if provided
    if (data.coachEmail && data.roles.includes('ATHLETE')) {
      await this.coachInvitationService.createInvitation(
        user.userId,
        data.coachEmail,
      );
    }

    // Invite athletes if provided
    if (
      data.athleteEmails &&
      data.athleteEmails.length > 0 &&
      data.roles.includes('COACH')
    ) {
      for (const email of data.athleteEmails) {
        try {
          await this.invitationService.createInvitation(user.userId, email);
        } catch (error) {
          // Log but don't fail the entire onboarding if one invitation fails
          this.logger.warn(
            `Failed to invite athlete ${maskEmail(email)}: ${error}`,
          );
        }
      }
    }

    return { success: true };
  };

  /**
   * The race the athlete prepares, told during onboarding: it starts the
   * calendar with a goal. Races have no time, so noon keeps it on the right
   * day whatever the time zone.
   */
  private async createTargetRace(
    userId: number,
    athleteId: number,
    race: TargetRaceDto,
    timeZone: string,
  ) {
    const preset = TARGET_RACE_PRESETS[race.distance];
    const startDate = zonedInstant(race.date, '12:00', timeZone);
    await this.prisma.event.create({
      data: {
        athleteId,
        createdById: userId,
        type: 'COMPETITION',
        name: race.name ?? preset.name,
        startDate,
        endDate: new Date(startDate.getTime() + 60 * 60 * 1000),
        competition: {
          create: {
            sport: preset.sport as SportType,
            goalDistance: preset.distance,
            priority: 'A',
          },
        },
      },
    });
  }

  public deleteAccount = async (user: AuthUser) => {
    await this.accountDeletionService.deleteAccount(user.userId);
    return { success: true };
  };
}
