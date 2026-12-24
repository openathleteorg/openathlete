import axios from 'axios';
import { z } from 'zod';

import { BadGatewayException, Injectable } from '@nestjs/common';

import { ConnectorProvider, ProviderAccount } from '@openathlete/database';

import { BaseProviderService, OAuthConfig, OAuthTokenResponse } from '../base';
import { providerRedirectUri } from '../base/provider-urls';

const SCOPES = 'user:read,results:read';
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;
const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
  token_type: z.string().optional(),
});
const userSchema = z.object({
  data: z.object({
    id: z.union([z.number().int().positive(), z.string().min(1)]),
  }),
});

@Injectable()
export class Concept2ProviderService extends BaseProviderService {
  protected readonly provider = ConnectorProvider.CONCEPT2;

  protected get oauthConfig(): OAuthConfig {
    return {
      authorizationUrl: 'https://log.concept2.com/oauth/authorize',
      tokenUrl: 'https://log.concept2.com/oauth/access_token',
      clientId: this.configService.get('CONCEPT2_CLIENT_ID') || '',
      clientSecret: this.configService.get('CONCEPT2_CLIENT_SECRET') || '',
      redirectUri: providerRedirectUri(
        this.configService.get('CONCEPT2_REDIRECT_URI'),
        this.configService.get('APP_URL'),
        'concept2',
      ),
      scopes: SCOPES.split(','),
    };
  }

  private async requestToken(
    params: Record<string, string>,
  ): Promise<OAuthTokenResponse> {
    const config = this.oauthConfig;
    const { data } = await axios.post<unknown>(
      config.tokenUrl,
      new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        scope: SCOPES,
        ...params,
      }).toString(),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 15000,
      },
    );
    const parsed = tokenSchema.safeParse(data);
    if (!parsed.success) {
      throw new BadGatewayException('Invalid Concept2 token response');
    }
    return parsed.data;
  }

  override exchangeCodeForTokens(code: string): Promise<OAuthTokenResponse> {
    return this.requestToken({
      grant_type: 'authorization_code',
      code,
      redirect_uri: this.oauthConfig.redirectUri,
    });
  }

  override refreshAccessToken(
    refreshToken: string,
  ): Promise<OAuthTokenResponse> {
    return this.requestToken({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
  }

  override getValidAccessToken(account: ProviderAccount): Promise<string> {
    return super.getValidAccessToken({
      ...account,
      expiresAt: account.expiresAt
        ? new Date(account.expiresAt.getTime() - EXPIRY_MARGIN_MS)
        : null,
    });
  }

  async connect(code: string, athleteId: number) {
    const tokens = await this.exchangeCodeForTokens(code);
    const { data } = await axios.get<unknown>(
      'https://log.concept2.com/api/users/me',
      {
        headers: {
          Authorization: `Bearer ${tokens.access_token}`,
          Accept: 'application/vnd.c2logbook.v1+json',
        },
        timeout: 15000,
      },
    );
    const user = userSchema.safeParse(data);
    if (!user.success || !tokens.refresh_token) {
      throw new BadGatewayException('Invalid Concept2 account response');
    }
    const externalUserId = String(user.data.data.id);
    await this.prisma.providerAccount.updateMany({
      where: {
        provider: this.provider,
        externalUserId,
        athleteId: { not: athleteId },
        status: 'active',
      },
      data: { status: 'revoked', accessToken: '', refreshToken: null },
    });
    return this.saveProviderAccount({
      athleteId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresIn: tokens.expires_in,
      scopes: SCOPES,
      externalUserId,
    });
  }
}
