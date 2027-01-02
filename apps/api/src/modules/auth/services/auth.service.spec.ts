import { sign } from 'jsonwebtoken';

import { ConflictException, UnauthorizedException } from '@nestjs/common';

import { AuthService, isSessionToken } from './auth.service';

function setup() {
  const existing = { userId: 7, email: 'runner@example.com' };
  const prisma = {
    user: {
      // Not found before creating, found once the concurrent call created it
      findFirst: jest
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(existing),
    },
  };
  const userService = {
    createAccount: jest
      .fn()
      .mockRejectedValue(new ConflictException('User already exists')),
  };
  const config = {
    get: (key: string) =>
      key === 'JWT_SECRET_KEY'
        ? 'test-jwt-secret-at-least-32-characters-long'
        : undefined,
    getOrThrow: () => 'test-jwt-secret-at-least-32-characters-long',
  };
  const firebase = {
    verifyIdToken: jest.fn().mockResolvedValue({
      email: 'Runner@Example.com',
      name: 'Run Ner',
    }),
  };
  const service = new AuthService(
    prisma as never,
    userService as never,
    config as never,
    firebase as never,
  );
  return { service, prisma, userService };
}

describe('AuthService.loginWithFirebase', () => {
  it('logs in the account a concurrent sign-in just created', async () => {
    const { service, userService } = setup();

    const tokens = await service.loginWithFirebase({ idToken: 'token' });

    expect(userService.createAccount).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'runner@example.com' }),
      // The provider sets the address: no need to match an invitation's
      { emailFromProvider: true, autoProvision: false },
    );
    expect(tokens).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
    });
  });

  it('creates the account in the language of the app', async () => {
    const { service, userService } = setup();
    userService.createAccount.mockReset().mockResolvedValue({ userId: 7 });

    await service.loginWithFirebase({ idToken: 'token', language: 'IT' });

    expect(userService.createAccount).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'runner@example.com', language: 'IT' }),
      { emailFromProvider: true, autoProvision: false },
    );
  });

  it('still fails when the account cannot be found afterwards', async () => {
    const { service, prisma } = setup();
    prisma.user.findFirst.mockReset().mockResolvedValue(null);

    await expect(
      service.loginWithFirebase({ idToken: 'token' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('a provider signs in to an account nobody had proven', () => {
  const createdAt = new Date('2026-12-01T10:00:00Z');
  const firebaseAt = (identityCreatedAt: Date | undefined) => {
    const { service, prisma, userService } = setup();
    const confirmEmailByProvider = jest.fn();
    Object.assign(userService, { confirmEmailByProvider });
    prisma.user.findFirst.mockReset().mockResolvedValue({
      userId: 7,
      email: 'runner@example.com',
      emailVerifiedAt: null,
      createdAt,
    });
    return {
      confirmEmailByProvider,
      prisma,
      signIn: () =>
        service.providerAccount({
          email: 'runner@example.com',
          createdAt: identityCreatedAt,
        }),
    };
  };

  it('keeps the access of an account this provider opened', async () => {
    const { signIn, confirmEmailByProvider } = firebaseAt(
      new Date(createdAt.getTime() - 2000),
    );
    await signIn();
    expect(confirmEmailByProvider).toHaveBeenCalledWith(7, {
      keepAccess: true,
    });
  });

  it.each([new Date('2026-12-20T10:00:00Z'), undefined])(
    'closes the access given before (identity of %s)',
    async (identityCreatedAt) => {
      const { signIn, confirmEmailByProvider } = firebaseAt(identityCreatedAt);
      await signIn();
      expect(confirmEmailByProvider).toHaveBeenCalledWith(7, {
        keepAccess: false,
      });
    },
  );

  it('changes nothing once the address is proven', async () => {
    const { signIn, confirmEmailByProvider, prisma } = firebaseAt(undefined);
    prisma.user.findFirst.mockResolvedValue({
      userId: 7,
      email: 'runner@example.com',
      emailVerifiedAt: createdAt,
      createdAt,
    });
    await signIn();
    expect(confirmEmailByProvider).not.toHaveBeenCalled();
  });
});

describe('isSessionToken', () => {
  const HOUR = 3600;
  it.each([
    [{ use: 'access' }, 'access', true],
    [{ use: 'refresh' }, 'access', false],
    [{ use: 'access' }, 'refresh', false],
    // Signed before the claim existed
    [{ iat: 0, exp: HOUR }, 'access', true],
    [{ iat: 0, exp: HOUR }, 'refresh', false],
    [{ iat: 0, exp: 30 * 24 * HOUR }, 'refresh', true],
    [{ iat: 0, exp: 30 * 24 * HOUR }, 'access', false],
  ] as const)('%j as %s: %s', (payload, use, expected) => {
    expect(isSessionToken(payload, use)).toBe(expected);
  });
});

describe('AuthService.providerAccount', () => {
  it('forwards auto-provisioning to the account creation', async () => {
    const { service, prisma, userService } = setup();
    prisma.user.findFirst.mockReset().mockResolvedValue(null);
    userService.createAccount.mockReset().mockResolvedValue({ userId: 7 });

    await expect(
      service.providerAccount(
        { email: 'Ana@Example.com' },
        { autoProvision: true },
      ),
    ).resolves.toEqual({ userId: 7, email: 'ana@example.com' });
    expect(userService.createAccount).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'ana@example.com' }),
      { emailFromProvider: true, autoProvision: true },
    );
  });
});

describe('AuthService.validateUser', () => {
  it('refuses the token of a deleted account without naming its email', async () => {
    const { service, prisma } = setup();
    Object.assign(prisma.user, {
      findUnique: jest.fn().mockResolvedValue(null),
    });

    const error = await service
      .validateUser({ userId: 7, email: 'runner@example.com' } as never)
      .catch((e: Error) => e);

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as Error).message).not.toContain('runner@example.com');
  });
});

describe('AuthService.refresh', () => {
  it('answers 401 to an expired or forged refresh token', async () => {
    const { service } = setup();
    const expired = sign(
      { userId: 7, exp: Math.floor(Date.now() / 1000) - 60 },
      'test-jwt-secret-at-least-32-characters-long',
    );

    await expect(service.refresh(expired)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(service.refresh('not-a-token')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});

describe('sessions after a password reset', () => {
  const issuedAt = 1_800_000_000;
  const payload = { userId: 7, email: 'runner@example.com', iat: issuedAt };
  const account = (changedAt: number | null) => ({
    userId: 7,
    email: 'runner@example.com',
    passwordChangedAt: changedAt === null ? null : new Date(changedAt * 1000),
    athlete: null,
    coachAthletes: [],
    clubMemberships: [],
  });
  const refreshToken = () =>
    sign(
      { ...payload, use: 'refresh', exp: Math.floor(Date.now() / 1000) + 3600 },
      'test-jwt-secret-at-least-32-characters-long',
    );

  it('refuses the tokens issued before', async () => {
    const { service, prisma } = setup();
    const user = account(issuedAt + 1);
    prisma.user.findFirst.mockReset().mockResolvedValue(user);
    Object.assign(prisma.user, {
      findUnique: jest.fn().mockResolvedValue(user),
    });

    await expect(
      service.validateUser({ ...payload, use: 'access' } as never),
    ).rejects.toThrow(UnauthorizedException);
    await expect(service.refresh(refreshToken())).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it.each([
    ['never reset', null],
    ['reset before the sign-in, in the same second', issuedAt + 0.9],
  ])('keeps the others (%s)', async (_, changedAt) => {
    const { service, prisma } = setup();
    const user = account(changedAt);
    prisma.user.findFirst.mockReset().mockResolvedValue(user);
    Object.assign(prisma.user, {
      findUnique: jest.fn().mockResolvedValue(user),
    });

    const session = await service.validateUser({
      ...payload,
      use: 'access',
    } as never);
    expect(session.userId).toBe(7);
    expect(session).not.toHaveProperty('passwordChangedAt');
    await expect(service.refresh(refreshToken())).resolves.toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
    });
  });
});
