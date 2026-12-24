import axios from 'axios';

import { BadGatewayException } from '@nestjs/common';

import { Concept2ProviderService } from './concept2.provider.service';

jest.mock('axios');
const http = jest.mocked(axios);

function setup() {
  const config = {
    get: jest.fn(
      (key: string) =>
        ({
          CONCEPT2_CLIENT_ID: 'client',
          CONCEPT2_CLIENT_SECRET: 'secret',
          APP_URL: 'https://app.example.org',
        })[key],
    ),
  };
  const prisma = {
    providerAccount: {
      updateMany: jest.fn(),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn(({ data }) => ({ providerAccountId: 7, ...data })),
      update: jest.fn(({ data }) => ({ ...data })),
    },
  };
  return {
    service: new Concept2ProviderService(prisma as never, config as never),
    prisma,
  };
}

const tokens = {
  access_token: 'access',
  refresh_token: 'refresh',
  expires_in: 3600,
  token_type: 'Bearer',
};

describe('Concept2 OAuth', () => {
  beforeEach(() => jest.clearAllMocks());

  it('requests only the read scopes', () => {
    const url = new URL(setup().service.getAuthorizationUri());
    expect(url.searchParams.get('scope')).toBe('user:read,results:read');
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://app.example.org/auth/callback/concept2',
    );
  });

  it('exchanges the code and stores the Concept2 user with its tokens', async () => {
    const { service, prisma } = setup();
    http.post.mockResolvedValueOnce({ data: tokens });
    http.get.mockResolvedValueOnce({ data: { data: { id: 123 } } });

    await service.connect('code', 8);

    const params = new URLSearchParams(http.post.mock.calls[0][1] as string);
    expect(params.get('scope')).toBe('user:read,results:read');
    expect(params.get('grant_type')).toBe('authorization_code');
    expect(params.get('redirect_uri')).toBe(
      'https://app.example.org/auth/callback/concept2',
    );
    expect(prisma.providerAccount.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          athleteId: 8,
          externalUserId: '123',
          accessToken: 'access',
          refreshToken: 'refresh',
        }),
      }),
    );
  });

  it('refreshes near expiry using the read scopes and stores the rotated token', async () => {
    const { service, prisma } = setup();
    http.post.mockResolvedValueOnce({
      data: { ...tokens, refresh_token: 'rotated' },
    });

    await service.getValidAccessToken({
      providerAccountId: 7,
      athleteId: 8,
      status: 'active',
      accessToken: 'old',
      refreshToken: 'previous',
      expiresAt: new Date(Date.now() + 60_000),
    } as never);

    const params = new URLSearchParams(http.post.mock.calls[0][1] as string);
    expect(params.get('grant_type')).toBe('refresh_token');
    expect(params.get('scope')).toBe('user:read,results:read');
    expect(params.get('refresh_token')).toBe('previous');
    expect(prisma.providerAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ refreshToken: 'rotated' }),
      }),
    );
  });

  it('rejects an incomplete token response rather than storing it', async () => {
    const { service, prisma } = setup();
    http.post.mockResolvedValueOnce({ data: { access_token: 'access' } });
    await expect(service.connect('code', 8)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
    expect(prisma.providerAccount.create).not.toHaveBeenCalled();
  });
});
