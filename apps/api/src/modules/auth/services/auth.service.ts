import { JwtPayload, sign, verify } from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';

import {
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ApiEnvSchemaType,
  AuthResponseDto,
  CreateAccountDto,
  FirebaseLoginDto,
  LoginDto,
} from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { AuthUser } from '../decorators/user.decorator';
import { FirebaseAuthService } from './firebase-auth.service';
import { UserService } from './user.service';

function deriveNames(params: { name?: string; email: string }): {
  firstName: string;
  lastName: string;
} {
  const safeName = (params.name || '').trim();
  if (safeName) {
    const parts = safeName.split(/\s+/g).filter(Boolean);
    if (parts.length === 1) {
      return { firstName: parts[0]!, lastName: '' };
    }
    return {
      firstName: parts[0]!,
      lastName: parts.slice(1).join(' '),
    };
  }

  const emailLocalPart = params.email.split('@')[0] || 'Athlete';
  return { firstName: emailLocalPart, lastName: '' };
}

/**
 * Whether a session token predates the last password reset: whoever holds
 * it signs in again. Token times are in whole seconds.
 */
export function isRevokedByPasswordReset(
  issuedAt: number | undefined,
  passwordChangedAt: Date | null,
): boolean {
  if (!passwordChangedAt) return false;
  return (issuedAt ?? 0) < Math.floor(passwordChangedAt.getTime() / 1000);
}

export type SessionTokenUse = 'access' | 'refresh';

/**
 * Whether a session token is of that kind: a refresh token opens no request,
 * an access token renews no session. Tokens signed before the claim existed
 * are told apart by their lifetime, an hour against thirty days.
 */
export function isSessionToken(
  payload: { iat?: number; exp?: number; use?: unknown },
  use: SessionTokenUse,
): boolean {
  if (payload.use !== undefined) return payload.use === use;
  const lifetime = (payload.exp ?? 0) - (payload.iat ?? 0);
  return lifetime > 24 * 3600 === (use === 'refresh');
}

/** An account and the provider identity first seen together, in ms */
const SAME_SIGNUP_MS = 10 * 60 * 1000;

/** Who a sign-in provider says the user is */
export type ProviderIdentity = {
  email: string;
  /** When the provider identity was created, if the provider tells */
  createdAt?: Date;
  name?: string;
  firstName?: string;
  lastName?: string;
  invitationToken?: string;
  coachInvitationToken?: string;
  clubJoinToken?: string;
  language?: CreateAccountDto['language'];
  unitSystem?: CreateAccountDto['unitSystem'];
};

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private userService: UserService,
    private readonly configService: ConfigService<ApiEnvSchemaType, true>,
    private readonly firebaseAuthService: FirebaseAuthService,
  ) {}

  private createToken(
    userId: number,
    email: string,
    isRefresh: boolean,
  ): string {
    return sign(
      { userId, email, use: isRefresh ? 'refresh' : 'access' },
      this.configService.getOrThrow('JWT_SECRET_KEY'),
      {
        expiresIn: isRefresh ? '30d' : '1h',
      },
    );
  }

  async login(credentials: LoginDto): Promise<AuthResponseDto> {
    const { email, password } = credentials;
    const user = await this.prisma.user.findFirst({
      where: {
        email: email.toLowerCase(),
      },
      select: {
        userId: true,
        password: true,
        email: true,
      },
    });
    if (!user?.password) throw new UnauthorizedException();

    await this.userService.comparePasswords(
      {
        pass_hash: user.password,
        pass_string: password,
      },
      { email },
    );

    return {
      accessToken: this.createToken(user.userId, user.email, false),
      refreshToken: this.createToken(user.userId, user.email, true),
    };
  }

  async refresh(refreshToken: string): Promise<AuthResponseDto> {
    let payload: JwtPayload & Partial<{ userId: number }>;
    try {
      payload = verify(
        refreshToken,
        this.configService.getOrThrow('JWT_SECRET_KEY'),
      ) as JwtPayload & Partial<{ userId: number }>;
    } catch {
      // Expired or forged: a 401 signs the app out, a 500 would keep it waiting
      throw new UnauthorizedException();
    }
    if (!payload.userId || !isSessionToken(payload, 'refresh')) {
      throw new UnauthorizedException();
    }
    const user = await this.prisma.user.findFirst({
      where: {
        userId: payload.userId,
      },
      select: {
        userId: true,
        email: true,
        passwordChangedAt: true,
      },
    });
    if (!user || isRevokedByPasswordReset(payload.iat, user.passwordChangedAt))
      throw new UnauthorizedException();

    return {
      accessToken: this.createToken(user.userId, user.email, false),
      refreshToken: this.createToken(user.userId, user.email, true),
    };
  }

  async loginWithFirebase(body: FirebaseLoginDto): Promise<AuthResponseDto> {
    const verified = await this.firebaseAuthService.verifyIdToken(body.idToken);
    const user = await this.providerAccount({
      email: verified.email,
      name: verified.name,
      createdAt: verified.createdAt,
      invitationToken: body.invitationToken,
      coachInvitationToken: body.coachInvitationToken,
      clubJoinToken: body.clubJoinToken,
      language: body.language,
      unitSystem: body.unitSystem,
    });
    return this.sessionFor(user);
  }

  /**
   * The account of an address a provider vouched for (Google,
   * Apple, an OpenID Connect provider), creating it on first sign-in within
   * the instance's sign-up mode, unless autoProvision (OIDC_AUTO_PROVISION).
   */
  async providerAccount(
    identity: ProviderIdentity,
    { autoProvision = false }: { autoProvision?: boolean } = {},
  ): Promise<{ userId: number; email: string }> {
    const email = identity.email.toLowerCase();

    const existing = await this.prisma.user.findFirst({
      where: { email },
      select: {
        userId: true,
        email: true,
        emailVerifiedAt: true,
        createdAt: true,
      },
    });
    if (existing && !existing.emailVerifiedAt) {
      // Signed up through this provider, before proofs were recorded
      const sameSignup =
        identity.createdAt !== undefined &&
        Math.abs(identity.createdAt.getTime() - existing.createdAt.getTime()) <
          SAME_SIGNUP_MS;
      await this.userService.confirmEmailByProvider(existing.userId, {
        keepAccess: sameSignup,
      });
    }

    let user: { userId: number; email: string } | null = existing && {
      userId: existing.userId,
      email: existing.email,
    };

    if (!user) {
      const derived = deriveNames({ name: identity.name, email });
      const firstName = identity.firstName?.trim() || derived.firstName;
      const lastName = identity.lastName?.trim() || derived.lastName;

      // Create a strong random password (OAuth users won't use it directly).
      const randomPassword = randomUUID();
      try {
        const created = await this.userService.createAccount(
          {
            email,
            password: randomPassword,
            firstName,
            lastName,
            invitationToken: identity.invitationToken,
            coachInvitationToken: identity.coachInvitationToken,
            clubJoinToken: identity.clubJoinToken,
            language: identity.language,
            unitSystem: identity.unitSystem,
          },
          { emailFromProvider: true, autoProvision },
        );
        user = { userId: created.userId, email };
      } catch (error) {
        // A concurrent sign-in for the same account created it first
        if (!(error instanceof ConflictException)) throw error;
        user = await this.prisma.user.findFirst({
          where: { email },
          select: { userId: true, email: true },
        });
        if (!user) throw error;
      }
    }

    return user;
  }

  /** The web app's session tokens for a user */
  sessionFor(user: { userId: number; email: string }): AuthResponseDto {
    return {
      accessToken: this.createToken(user.userId, user.email, false),
      refreshToken: this.createToken(user.userId, user.email, true),
    };
  }

  async validateUser(payload: JwtPayload): Promise<AuthUser> {
    if (!payload.userId || !isSessionToken(payload, 'access')) {
      throw new UnauthorizedException();
    }
    if (!payload.email) {
      throw new UnauthorizedException();
    }
    try {
      const found = await this.prisma.user.findUnique({
        where: {
          email: payload.email,
        },
        select: {
          userId: true,
          email: true,
          passwordChangedAt: true,
          athlete: {
            select: {
              athleteId: true,
            },
          },
          coachAthletes: {
            select: {
              athleteId: true,
            },
          },
          clubMemberships: { select: { clubId: true, role: true } },
        },
      });

      // A token outliving its account (deleted, email changed) or its
      // password: the client signs in again, nothing is broken
      if (
        !found ||
        found.userId !== payload.userId ||
        isRevokedByPasswordReset(payload.iat, found.passwordChangedAt)
      ) {
        throw new UnauthorizedException();
      }
      const { passwordChangedAt: _, ...user } = found;

      return {
        ...user,
        userId: user.userId,
        athlete: user.athlete ? { athleteId: user.athlete.athleteId } : null,
        coachAthletes:
          user.coachAthletes?.map((ca) => ({ athleteId: ca.athleteId })) || [],
        clubMemberships: user.clubMemberships,
      };
    } catch (error) {
      if (!(error instanceof UnauthorizedException)) {
        this.logger.error('Error in validateUser', error);
      }
      throw error;
    }
  }
}
