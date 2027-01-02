import { isAxiosError } from 'axios';
import { Request, Response } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';

import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  RawBodyRequest,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthGuard } from '@nestjs/passport';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';

import { ConnectorProvider, SportType } from '@openathlete/database';
import type { ApiEnvSchemaType } from '@openathlete/shared';
import {
  COROS_REGIONS,
  CorosRegion,
  ImportAllActivitiesDto,
  ProviderPreferencesDto,
  STRAVA_CONNECTION_LIMIT_ERROR,
  getProviderSyncCapabilities,
  importAllActivitiesDtoSchema,
  isFullImportInProgress,
  providerPreferencesSchema,
} from '@openathlete/shared';

import { JwtUser, UserTypeGuard } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { QueueService } from 'src/modules/queue/queue.service';

import {
  PolarWebhookPayload,
  SuuntoWebhookPayload,
} from '../../core/types/connector';
import { configuredProviders } from '../base/provider-config';
import {
  GARMIN_LEGACY_WEBHOOK_SEGMENT,
  garminLegacyUntil,
  isGarminLegacyAccount,
} from '../garmin-legacy';
import {
  Concept2ProviderService,
  CorosProviderService,
  SuuntoProviderService,
} from '../providers';
import {
  GarminProviderService,
  garminSharesHistory,
} from '../providers/garmin.provider.service';
import { PolarProviderService } from '../providers/polar.provider.service';
import {
  StravaProviderService,
  hasStravaWriteScope,
} from '../providers/strava.provider.service';
import { ProviderExportScheduler } from '../scheduler.service';

// A limited import counts months as 30 days: a day either way is fine
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

function toConnectorProvider(provider: ConnectorProvider): ConnectorProvider {
  return provider as unknown as ConnectorProvider;
}

@ApiTags('Provider')
@Controller('provider')
export class ProviderOAuthController {
  private readonly logger = new Logger(ProviderOAuthController.name);

  constructor(
    private readonly configService: ConfigService<ApiEnvSchemaType, true>,
    private readonly stravaProviderService: StravaProviderService,
    private readonly garminProviderService: GarminProviderService,
    private readonly suuntoProviderService: SuuntoProviderService,
    private readonly corosProviderService: CorosProviderService,
    private readonly polarProviderService: PolarProviderService,
    private readonly concept2ProviderService: Concept2ProviderService,
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => QueueService))
    private readonly queueService: QueueService,
    private readonly exportScheduler: ProviderExportScheduler,
  ) {}

  private async getAthleteForUser(user: AuthUser) {
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: user.userId },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }

    return athlete;
  }

  private async getProviderAccountForUser(
    user: AuthUser,
    providerEnum: ConnectorProvider,
  ) {
    const athlete = await this.getAthleteForUser(user);

    const account = await this.prisma.providerAccount.findFirst({
      where: {
        athleteId: athlete.athleteId,
        provider: providerEnum,
        status: 'active',
      },
    });

    if (!account) {
      throw new NotFoundException('Provider account not found');
    }

    return { athlete, account };
  }

  /**
   * Get OAuth authorization URI for a provider
   * For Garmin (PKCE), also returns code_verifier that must be sent back during token exchange
   */
  @Get(':provider/uri')
  @ApiOperation({
    summary: 'Get OAuth authorization URI for a provider',
    description:
      'Generates the OAuth authorization URI for connecting a fitness provider account. Supported providers: STRAVA, GARMIN, SUUNTO, COROS, POLAR. Garmin and COROS use the PKCE flow: the response also holds a code verifier that the client stores and sends back during token exchange. The client should redirect the user to the returned URI to initiate the OAuth flow.',
  })
  @ApiParam({
    name: 'provider',
    type: String,
    enum: Object.values(ConnectorProvider),
    description: 'Provider name (case-insensitive)',
    example: 'strava',
  })
  @ApiQuery({
    name: 'region',
    required: false,
    enum: COROS_REGIONS,
    description: 'Region of the COROS account (COROS only)',
  })
  @ApiResponse({
    status: 200,
    description: 'Authorization URI generated successfully',
    schema: {
      type: 'object',
      properties: {
        uri: {
          type: 'string',
          format: 'uri',
          example: 'https://www.strava.com/oauth/authorize?client_id=...',
          description: 'OAuth authorization URL to redirect user to',
        },
        codeVerifier: {
          type: 'string',
          nullable: true,
          description:
            'PKCE code verifier (Garmin and COROS). Must be stored securely and sent back during token exchange.',
          example: 'abc123def456...',
        },
      },
      required: ['uri'],
    },
  })
  @ApiResponse({
    status: 400,
    description: 'Bad request - provider not supported',
  })
  @ApiResponse({
    status: 503,
    description:
      'PROVIDER_NOT_CONFIGURED - the connector is not set up on this instance',
  })
  async getAuthorizationUri(
    @Param('provider') provider: string,
    @Query('region') region?: string,
  ) {
    const providerEnum = provider.toUpperCase() as ConnectorProvider;
    this.assertConfigured(providerEnum);

    switch (providerEnum) {
      case ConnectorProvider.STRAVA:
        return { uri: this.stravaProviderService.getAuthorizationUri() };
      case ConnectorProvider.GARMIN:
        // Garmin uses PKCE - return both URI and code_verifier
        // Client must store code_verifier and send it back during token exchange
        // Note: In production, code_verifier should be stored server-side (session/Redis)
        // For now, returning it to client - they must store it securely and send it back
        return this.garminProviderService.getAuthorizationUriWithPKCE();
      case ConnectorProvider.SUUNTO:
        return { uri: this.suuntoProviderService.getAuthorizationUri() };
      case ConnectorProvider.COROS:
        if (!COROS_REGIONS.includes(region as CorosRegion)) {
          throw new BadRequestException('Unknown COROS region');
        }
        return this.corosProviderService.getAuthorizationUriForRegion(
          region as CorosRegion,
        );
      case ConnectorProvider.POLAR:
        return { uri: this.polarProviderService.getAuthorizationUri() };
      case ConnectorProvider.CONCEPT2:
        return { uri: this.concept2ProviderService.getAuthorizationUri() };
      default:
        throw new BadRequestException(`Provider ${provider} not supported`);
    }
  }

  /**
   * Without its client settings a connector would send the user to the
   * provider with an empty client_id: refuse it up front.
   */
  private assertConfigured(provider: ConnectorProvider) {
    const configured = configuredProviders((key) =>
      this.configService.get(key),
    );
    if (!configured.includes(provider)) {
      throw new ServiceUnavailableException('PROVIDER_NOT_CONFIGURED');
    }
  }

  /**
   * Exchange OAuth code for tokens and save provider account
   */
  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Post(':provider/token')
  @ApiOperation({
    summary: 'Connect provider account via OAuth',
    description:
      "Exchanges the OAuth authorization code for access and refresh tokens, then saves the provider account linked to the authenticated user's athlete profile. For Garmin (PKCE flow), the codeVerifier parameter is required and must match the one returned during authorization URI generation. Each provider has specific handling: Strava extracts athlete information, Garmin uses PKCE verification, Suunto extracts external user ID from JWT token, COROS uses PKCE with a client registered for the connection, Polar uses a standard OAuth flow.",
  })
  @ApiParam({
    name: 'provider',
    type: String,
    enum: Object.values(ConnectorProvider),
    description: 'Provider name (case-insensitive)',
    example: 'strava',
  })
  @ApiBody({
    description: 'OAuth token exchange data',
    schema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'OAuth authorization code received from provider',
          example: 'abc123def456...',
        },
        codeVerifier: {
          type: 'string',
          description:
            'PKCE code verifier (required for Garmin and COROS, optional for others)',
          example: 'xyz789uvw012...',
        },
      },
      required: ['code'],
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Provider account connected successfully',
    schema: {
      type: 'object',
      properties: {
        providerAccountId: { type: 'number', example: 1 },
        provider: {
          type: 'string',
          enum: Object.values(ConnectorProvider),
          example: 'STRAVA',
        },
        status: { type: 'string', example: 'active' },
        athleteId: { type: 'number', example: 1 },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description:
      'Bad request - provider not supported, codeVerifier missing for Garmin, or invalid OAuth code',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  @ApiResponse({
    status: 404,
    description: 'Not found - athlete not found for user',
  })
  async connectProvider(
    @JwtUser() user: AuthUser,
    @Param('provider') provider: string,
    @Body()
    body: {
      code: string;
      codeVerifier?: string;
      /** Scopes the user accepted, from the redirect (Strava) */
      scope?: string;
    },
  ) {
    const { code } = body;
    const providerEnum = provider.toUpperCase() as ConnectorProvider;

    const athlete = await this.getAthleteForUser(user);
    if (providerEnum === ConnectorProvider.CONCEPT2) {
      this.assertConfigured(providerEnum);
      if (typeof code !== 'string' || !code.trim()) {
        throw new BadRequestException(
          'Concept2 authorization code is required',
        );
      }
    }

    try {
      switch (providerEnum) {
        case ConnectorProvider.STRAVA:
          return await this.stravaProviderService.connect(
            user,
            code,
            typeof body.scope === 'string' ? body.scope : undefined,
          );
        case ConnectorProvider.GARMIN: {
          // Garmin PKCE requires code_verifier
          const codeVerifier = body.codeVerifier;
          if (!codeVerifier) {
            throw new Error(
              'codeVerifier is required for Garmin OAuth (PKCE flow)',
            );
          }
          const account = await this.garminProviderService.connect(
            code,
            codeVerifier,
            athlete.athleteId,
          );
          // The coming sessions reach the watch now, not with tonight's
          // sync: a first connection, or one that moved to another Garmin
          // app, whose exports start over
          void this.exportScheduler
            .syncExportsForWindow(undefined, undefined, athlete.athleteId)
            .catch((error) =>
              this.logger.warn(
                `Could not send the coming sessions to Garmin after connecting: ${error instanceof Error ? error.message : String(error)}`,
              ),
            );
          return account;
        }
        case ConnectorProvider.SUUNTO: {
          const tokenResponse =
            await this.suuntoProviderService.exchangeCodeForTokens(code);
          // Try to get user ID or username from token (JWT decode)
          // Prefer username as webhooks use username
          const externalUserId = await this.suuntoProviderService.getUserId(
            tokenResponse.access_token,
          );
          this.logger.log(
            `Suunto OAuth: Extracted external_userId: ${externalUserId || 'none'}`,
          );
          return await this.suuntoProviderService.saveProviderAccount({
            athleteId: athlete.athleteId,
            accessToken: tokenResponse.access_token,
            refreshToken: tokenResponse.refresh_token || '',
            expiresIn: tokenResponse.expires_in,
            scopes: tokenResponse.scope,
            externalUserId: externalUserId || undefined,
          });
        }
        case ConnectorProvider.COROS: {
          if (!body.codeVerifier) {
            throw new BadRequestException('codeVerifier is required for COROS');
          }
          return await this.corosProviderService.connect(
            code,
            body.codeVerifier,
            athlete.athleteId,
          );
        }
        case ConnectorProvider.POLAR: {
          return await this.polarProviderService.connect(
            code,
            athlete.athleteId,
          );
        }
        case ConnectorProvider.CONCEPT2: {
          const account = await this.concept2ProviderService.connect(
            code,
            athlete.athleteId,
          );
          return {
            providerAccountId: account.providerAccountId,
            provider: account.provider,
            status: account.status,
            athleteId: account.athleteId,
          };
        }
        default:
          throw new Error(`Provider ${provider} not supported`);
      }
    } catch (error) {
      // Strava limits how many athletes an app may connect
      if (
        providerEnum === ConnectorProvider.STRAVA &&
        isAxiosError(error) &&
        error.response?.status === 403
      ) {
        throw new ConflictException({
          code: STRAVA_CONNECTION_LIMIT_ERROR,
          message: 'Strava accepts no more connections from this app',
        });
      }
      // The code was already used, or has expired: the user only has to connect again
      if (isAxiosError(error) && error.response?.status === 400) {
        throw new BadRequestException(
          'The provider refused the authorization code',
        );
      }
      throw error;
    }
  }

  /**
   * Disconnect a provider account
   */
  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Post(':provider/disconnect')
  @ApiOperation({
    summary: 'Disconnect provider account',
    description:
      "Disconnects a connected provider account by revoking access and marking the account as revoked. For Garmin, calls the deleteUserRegistration API before revoking. For Suunto and Strava, calls the deauthorize API before revoking. The provider account status is updated to 'revoked' instead of being deleted, preserving historical data.",
  })
  @ApiParam({
    name: 'provider',
    type: String,
    enum: Object.values(ConnectorProvider),
    description: 'Provider name (case-insensitive)',
    example: 'strava',
  })
  @ApiResponse({
    status: 200,
    description: 'Provider account disconnected successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        message: {
          type: 'string',
          example: 'Disconnected from strava',
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  @ApiResponse({
    status: 404,
    description: 'Not found - provider account not found for user',
  })
  async disconnectProvider(
    @JwtUser() user: AuthUser,
    @Param('provider') provider: string,
  ) {
    const providerEnum = provider.toUpperCase() as ConnectorProvider;

    const { account } = await this.getProviderAccountForUser(
      user,
      providerEnum,
    );

    // Garmin must stop sending this user's data: deregister them there
    if (providerEnum === ConnectorProvider.GARMIN) {
      await this.garminProviderService.disconnect(account);
      return { success: true, message: `Disconnected from ${provider}` };
    }

    // For Suunto, call deauthorize API before revoking
    if (providerEnum === ConnectorProvider.SUUNTO && account.accessToken) {
      try {
        await this.suuntoProviderService.deauthorize(account.accessToken);
      } catch (error) {
        // Log error but continue with revocation
        // Token might already be expired or invalid
        this.logger.error(
          `Failed to deauthorize Suunto: ${error instanceof Error ? error.message : String(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      }
    }

    if (providerEnum === ConnectorProvider.POLAR) {
      await this.polarProviderService.disconnect(account);
    }

    if (providerEnum === ConnectorProvider.STRAVA) {
      await this.stravaProviderService.disconnect(account);
    }

    // Update status to revoked instead of deleting
    await this.prisma.providerAccount.update({
      where: {
        providerAccountId: account.providerAccountId,
      },
      data: {
        status: 'revoked',
        // No "your sync stopped" email for this one
        disconnectedByUser: true,
        ...(providerEnum === ConnectorProvider.CONCEPT2 && {
          accessToken: '',
          refreshToken: null,
        }),
      },
    });

    return { success: true, message: `Disconnected from ${provider}` };
  }

  /**
   * Get connected providers for current user
   */
  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Get('connected')
  @ApiOperation({
    summary: 'Get all connected provider accounts',
    description:
      "Retrieves a list of all active provider accounts connected to the authenticated user's athlete profile. Returns provider information including connection status, preferences (import/export settings), and full import status.",
  })
  @ApiResponse({
    status: 200,
    description: 'List of connected providers retrieved successfully',
    schema: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          provider: {
            type: 'string',
            enum: Object.values(ConnectorProvider),
            example: 'STRAVA',
          },
          status: {
            type: 'string',
            example: 'active',
            description: 'Account status (active, revoked, etc.)',
          },
          connectedAt: {
            type: 'string',
            format: 'date-time',
            example: '2024-01-01T00:00:00.000Z',
            description: 'When the account was connected',
          },
          importActivitiesEnabled: {
            type: 'boolean',
            example: true,
            description: 'Whether activity import is enabled',
          },
          excludedSports: {
            type: 'array',
            items: { type: 'string', example: 'WALK' },
            description:
              'Sports left out of the activity import; empty imports every sport',
          },
          importedActivities: {
            type: 'integer',
            example: 12,
            description: 'Activities saved from this provider for the athlete',
          },
          skippedBySportFilter: {
            type: 'integer',
            example: 5,
            description:
              'Activities the provider sent that the sport filter left out',
          },
          exportWorkoutsEnabled: {
            type: 'boolean',
            example: false,
            description: 'Whether workout export is enabled',
          },
          importMetricsEnabled: {
            type: 'boolean',
            example: false,
            description: 'Whether metrics import is enabled',
          },
          activityDescriptionEnabled: {
            type: 'boolean',
            example: true,
            description:
              "Whether OpenAthlete's analysis is written into new activities' descriptions (Strava)",
          },
          activityDescriptionLanguage: {
            type: 'string',
            nullable: true,
            example: null,
            description:
              "Language of that analysis; null follows the user's language",
          },
          activityDescriptionAuthorized: {
            type: 'boolean',
            example: true,
            description:
              'Whether the connection allows editing activities; without it, the user connects again to turn the analysis on',
          },
          needsReconnect: {
            type: 'boolean',
            example: false,
            description:
              'Garmin, on an instance moving to another Garmin app: the connection was made through the former app and the user must connect again',
          },
          reconnectBy: {
            type: 'string',
            nullable: true,
            example: '2027-01-31',
            description:
              'Last day (YYYY-MM-DD) such a connection keeps working, when the instance announces one',
          },
          historyShared: {
            type: 'boolean',
            example: true,
            description:
              'Whether the provider lets us import the history; false when a Garmin user did not allow sharing it',
          },
          fullImportRequestedAt: {
            type: 'string',
            format: 'date-time',
            nullable: true,
            example: '2024-01-01T00:00:00.000Z',
            description: 'When full historical import was requested',
          },
          fullImportCompletedAt: {
            type: 'string',
            format: 'date-time',
            nullable: true,
            example: '2024-01-02T00:00:00.000Z',
            description: 'When full historical import was completed',
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  async getConnectedProviders(@JwtUser() user: AuthUser) {
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: user.userId },
      include: {
        providerAccounts: {
          where: {
            status: 'active',
          },
        },
      },
    });

    if (!athlete) {
      return [];
    }

    // The import summary: what each connection brought, and what its sport
    // filter left out
    const accountIds = athlete.providerAccounts.map((a) => a.providerAccountId);
    const [imported, skipped] = accountIds.length
      ? await Promise.all([
          this.prisma.eventActivity.groupBy({
            by: ['provider'],
            where: {
              provider: {
                in: athlete.providerAccounts.map((account) => account.provider),
              },
              event: { athleteId: athlete.athleteId },
            },
            _count: { _all: true },
          }),
          this.prisma.providerSkippedImport.groupBy({
            by: ['providerAccountId'],
            where: { providerAccountId: { in: accountIds } },
            _count: { _all: true },
          }),
        ])
      : [[], []];

    return athlete.providerAccounts.map((account) => ({
      provider: account.provider,
      status: account.status,
      connectedAt: account.createdAt,
      importActivitiesEnabled: account.importActivitiesEnabled,
      excludedSports: account.excludedSports,
      importedActivities:
        imported.find((row) => row.provider === account.provider)?._count
          ._all ?? 0,
      skippedBySportFilter:
        skipped.find(
          (row) => row.providerAccountId === account.providerAccountId,
        )?._count._all ?? 0,
      exportWorkoutsEnabled: account.exportWorkoutsEnabled,
      importMetricsEnabled: account.importMetricsEnabled,
      activityDescriptionEnabled: account.activityDescriptionEnabled,
      activityDescriptionLanguage: account.activityDescriptionLanguage,
      activityDescriptionAuthorized:
        account.provider === ConnectorProvider.STRAVA &&
        hasStravaWriteScope(account.scopes),
      historyShared:
        account.provider !== ConnectorProvider.GARMIN ||
        garminSharesHistory(account.scopes),
      needsReconnect:
        account.status === 'active' &&
        isGarminLegacyAccount(account, this.configService),
      reconnectBy: garminLegacyUntil(this.configService),
      fullImportRequestedAt: account.fullImportRequestedAt,
      fullImportCompletedAt: account.fullImportCompletedAt,
    }));
  }

  /**
   * Update provider synchronization preferences
   */
  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Patch(':provider/preferences')
  @ApiOperation({
    summary: 'Update provider synchronization preferences',
    description:
      "Updates the synchronization preferences for a connected provider account. Only provided fields will be updated. The preferences are validated against the provider's capabilities (e.g., not all providers support exporting workouts or importing metrics). At least one preference must be provided.",
  })
  @ApiParam({
    name: 'provider',
    type: String,
    enum: Object.values(ConnectorProvider),
    description: 'Provider name (case-insensitive)',
    example: 'strava',
  })
  @ApiBody({
    description: 'Provider preferences to update',
    schema: {
      type: 'object',
      properties: {
        importActivitiesEnabled: {
          type: 'boolean',
          description: 'Enable/disable automatic activity import from provider',
          example: true,
        },
        excludedSports: {
          type: 'array',
          items: { type: 'string', example: 'WALK' },
          description:
            'Sports to leave out of the activity import (history, webhooks and sync). Applies to what is imported next: nothing already saved is deleted. Empty imports every sport',
          example: ['WALK', 'SOCCER'],
        },
        exportWorkoutsEnabled: {
          type: 'boolean',
          description:
            'Enable/disable workout export to provider (not all providers support this)',
          example: false,
        },
        importMetricsEnabled: {
          type: 'boolean',
          description:
            'Enable/disable metrics import from provider (not all providers support this)',
          example: false,
        },
        activityDescriptionEnabled: {
          type: 'boolean',
          description:
            "Enable/disable writing OpenAthlete's analysis into new activities' descriptions (Strava). Enabling needs a connection that allows editing activities",
          example: true,
        },
        activityDescriptionLanguage: {
          type: 'string',
          nullable: true,
          enum: ['FR', 'EN', 'IT', 'ES', 'PT_BR', 'DE', 'PL', 'NL'],
          description: "Language of that analysis; null follows the user's",
          example: 'EN',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Provider preferences updated successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description:
      'Bad request - feature not available for provider, no preferences provided, or invalid provider',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  @ApiResponse({
    status: 404,
    description: 'Not found - provider account not found for user',
  })
  async updateProviderPreferences(
    @JwtUser() user: AuthUser,
    @Param('provider') provider: string,
    @Body(new ZodValidationPipe(providerPreferencesSchema))
    body: ProviderPreferencesDto,
  ) {
    const providerEnum = provider.toUpperCase() as ConnectorProvider;
    const { account } = await this.getProviderAccountForUser(
      user,
      providerEnum,
    );

    const connectorProviderKey = toConnectorProvider(providerEnum);
    const capabilities = getProviderSyncCapabilities(connectorProviderKey);

    const data: Record<string, unknown> = {};

    if (body.importActivitiesEnabled !== undefined) {
      if (!capabilities.importActivities) {
        throw new BadRequestException(
          `Importing activities is not available for ${provider}`,
        );
      }
      data.importActivitiesEnabled = body.importActivitiesEnabled;
    }

    if (body.exportWorkoutsEnabled !== undefined) {
      if (!capabilities.exportWorkouts) {
        throw new BadRequestException(
          `Exporting workouts is not available for ${provider}`,
        );
      }
      data.exportWorkoutsEnabled = body.exportWorkoutsEnabled;
    }

    if (body.importMetricsEnabled !== undefined) {
      if (!capabilities.importMetrics) {
        throw new BadRequestException(
          `Importing metrics is not available for ${provider}`,
        );
      }
      data.importMetricsEnabled = body.importMetricsEnabled;
    }

    if (
      body.activityDescriptionEnabled !== undefined ||
      body.activityDescriptionLanguage !== undefined
    ) {
      if (!capabilities.writeActivityDescription) {
        throw new BadRequestException(
          `Writing activity descriptions is not available for ${provider}`,
        );
      }
      // Accounts connected before the feature can't edit activities: the
      // app sends the user through Strava's consent page first
      if (
        body.activityDescriptionEnabled === true &&
        !hasStravaWriteScope(account.scopes)
      ) {
        throw new BadRequestException({
          code: 'STRAVA_WRITE_SCOPE_REQUIRED',
          message: 'Connect Strava again to allow editing activities',
        });
      }
      if (body.activityDescriptionEnabled !== undefined) {
        data.activityDescriptionEnabled = body.activityDescriptionEnabled;
      }
      if (body.activityDescriptionLanguage !== undefined) {
        data.activityDescriptionLanguage = body.activityDescriptionLanguage;
      }
    }

    if (body.excludedSports !== undefined) {
      if (!capabilities.importActivities) {
        throw new BadRequestException(
          `Importing activities is not available for ${provider}`,
        );
      }
      data.excludedSports = body.excludedSports;
    }

    await this.prisma.$transaction([
      this.prisma.providerAccount.update({
        where: {
          providerAccountId: account.providerAccountId,
        },
        data,
      }),
      // A sport taken off the filter comes in again from the next import:
      // its receipts no longer count as skipped
      ...(body.excludedSports !== undefined
        ? [
            this.prisma.providerSkippedImport.deleteMany({
              where: {
                providerAccountId: account.providerAccountId,
                sport: { notIn: body.excludedSports as SportType[] },
              },
            }),
          ]
        : []),
    ]);

    // Polar sends webhooks for new data only: fetch the days it already has
    if (
      providerEnum === ConnectorProvider.POLAR &&
      body.importMetricsEnabled === true
    ) {
      await this.queueService.addPolarMetricsJob(account.providerAccountId, 0);
    }
    if (
      providerEnum === ConnectorProvider.COROS &&
      body.importMetricsEnabled === true
    ) {
      await this.queueService.addCorosMetricsJob(account.providerAccountId);
    }

    return { success: true };
  }

  /**
   * Trigger historical import for a provider
   */
  @UseGuards(AuthGuard('jwt'), UserTypeGuard)
  @ApiBearerAuth()
  @Post(':provider/import-all')
  @ApiOperation({
    summary: 'Trigger full historical activity import',
    description:
      'Queues a historical activity import and returns immediately. Concept2 is limited to the last 31 days; other providers may offer longer histories. The worker lists the history and imports activities progressively. Activity import must be enabled and concurrent historical imports are refused.',
  })
  @ApiParam({
    name: 'provider',
    type: String,
    enum: Object.values(ConnectorProvider),
    description: 'Provider name (case-insensitive). Must support full import.',
    example: 'strava',
  })
  @ApiResponse({
    status: 200,
    description: 'Historical import triggered successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        queued: {
          type: 'boolean',
          description:
            'The import was queued; the worker lists the history and imports activities progressively',
          example: true,
        },
        message: {
          type: 'string',
          nullable: true,
          description: 'Informational message (e.g., if already completed)',
          example: 'Full import already completed',
        },
      },
      required: ['success'],
    },
  })
  @ApiResponse({
    status: 400,
    description:
      'Bad request - activity import disabled, provider does not support full import, or import already in progress',
  })
  @ApiResponse({
    status: 401,
    description: 'Unauthorized - invalid or missing authentication token',
  })
  @ApiResponse({
    status: 404,
    description: 'Not found - provider account not found for user',
  })
  @ApiBody({
    required: false,
    schema: {
      type: 'object',
      properties: {
        months: {
          type: 'integer',
          minimum: 1,
          maximum: 24,
          description:
            'Only the last months (Strava, COROS, Suunto). The settings can then still ask for the whole history.',
        },
      },
    },
  })
  async importAllActivities(
    @JwtUser() user: AuthUser,
    @Param('provider') provider: string,
    @Body(new ZodValidationPipe(importAllActivitiesDtoSchema))
    body: ImportAllActivitiesDto,
  ) {
    const providerEnum = provider.toUpperCase() as ConnectorProvider;
    const { account } = await this.getProviderAccountForUser(
      user,
      providerEnum,
    );

    if (!account.importActivitiesEnabled) {
      throw new BadRequestException(
        `Importing activities is disabled for ${provider}`,
      );
    }

    // Garmin would refuse it: the settings tell the user how to allow it
    if (
      providerEnum === ConnectorProvider.GARMIN &&
      !garminSharesHistory(account.scopes)
    ) {
      throw new BadRequestException(
        'This Garmin user does not share their history with OpenAthlete',
      );
    }

    const connectorProviderKey = toConnectorProvider(providerEnum);
    const capabilities = getProviderSyncCapabilities(connectorProviderKey);

    if (!capabilities.supportsFullImport || !capabilities.importActivities) {
      throw new BadRequestException(
        `Historical import is not available for ${provider}`,
      );
    }

    if (account.fullImportCompletedAt) {
      return { success: true, message: 'Full import already completed' };
    }

    if (isFullImportInProgress(account)) {
      throw new BadRequestException(
        'A historical import is already in progress',
      );
    }

    // Listing the whole history can take minutes: the worker does it
    await this.prisma.providerAccount.update({
      where: { providerAccountId: account.providerAccountId },
      data: { fullImportRequestedAt: new Date(), fullImportCompletedAt: null },
    });
    try {
      await this.queueService.addFullImportJob(account.providerAccountId, {
        since:
          providerEnum === ConnectorProvider.CONCEPT2
            ? new Date(Date.now() - 31 * 24 * 60 * 60 * 1000)
            : body?.months
              ? new Date(Date.now() - body.months * MONTH_MS)
              : undefined,
      });
    } catch (error) {
      await this.prisma.providerAccount.update({
        where: { providerAccountId: account.providerAccountId },
        data: { fullImportRequestedAt: null },
      });
      throw error;
    }

    return { success: true, queued: true };
  }

  /**
   * Strava webhook verification (GET)
   */
  @SkipThrottle()
  @Get('strava/webhook')
  @ApiOperation({
    summary: 'Strava webhook verification',
    description:
      "Handles Strava webhook subscription verification (GET request). Strava sends a GET request with hub.mode='subscribe', hub.verify_token, and hub.challenge to verify the webhook endpoint. Returns the challenge if the verify token matches the configured STRAVA_WEBHOOK_TOKEN.",
  })
  @ApiQuery({
    name: 'hub.mode',
    type: String,
    description: 'Webhook mode (should be "subscribe")',
    example: 'subscribe',
  })
  @ApiQuery({
    name: 'hub.verify_token',
    type: String,
    description: 'Verification token from Strava',
    example: 'your-verify-token',
  })
  @ApiQuery({
    name: 'hub.challenge',
    type: String,
    description: 'Challenge string from Strava to echo back',
    example: 'challenge-string-123',
  })
  @ApiResponse({
    status: 200,
    description: 'Webhook verified successfully',
    schema: {
      type: 'object',
      properties: {
        'hub.challenge': {
          type: 'string',
          example: 'challenge-string-123',
        },
      },
    },
  })
  @ApiResponse({
    status: 403,
    description: 'Forbidden - verification token mismatch',
  })
  async stravaWebhookGet(@Req() request: Request, @Res() response: Response) {
    const mode = request.query['hub.mode'];
    const token = request.query['hub.verify_token'];
    const challenge = request.query['hub.challenge'];
    const verifyToken = this.configService.get('STRAVA_WEBHOOK_TOKEN');
    // Without a token set, any caller would pass: refuse instead
    const verified =
      mode === 'subscribe' && !!verifyToken && token === verifyToken;
    this.logger.log(
      `Strava webhook verification ${verified ? 'accepted' : 'refused'} (mode=${mode})`,
    );
    if (verified) {
      return response.status(200).send({ 'hub.challenge': challenge });
    }
    return response.sendStatus(403);
  }

  /**
   * Strava webhook handler (POST)
   */
  @SkipThrottle()
  @Post('strava/webhook')
  @ApiOperation({
    summary: 'Strava webhook event handler',
    description:
      'Receives and processes webhook events from Strava. Handles activity creation and deletion events. When an activity is created, it triggers an import if activity import is enabled for the connected account. The webhook payload includes the activity object_id, owner_id, and aspect_type (create or delete).',
  })
  @ApiBody({
    description: 'Strava webhook payload',
    schema: {
      type: 'object',
      properties: {
        object_id: {
          type: 'number',
          description: 'Strava activity ID',
          example: 123456789,
        },
        owner_id: {
          type: 'number',
          description: 'Strava athlete ID',
          example: 987654321,
        },
        aspect_type: {
          type: 'string',
          enum: ['create', 'delete'],
          description: 'Type of event (create or delete)',
          example: 'create',
        },
      },
      required: ['object_id', 'owner_id', 'aspect_type'],
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Webhook event processed successfully',
  })
  async stravaWebhookPost(
    @Body()
    body: {
      object_id: number;
      owner_id: number;
      aspect_type: 'create' | 'update' | 'delete';
      subscription_id?: number;
    },
  ) {
    await this.stravaProviderService.handleWebhook(body);
  }

  /**
   * Garmin notifications. Garmin posts each summary type (activities,
   * activity files, dailies, sleeps..., deregistrations and permission
   * changes) to the URL set for it in its endpoint configuration tool, which
   * carries GARMIN_WEBHOOK_SECRET; any suffix after it is accepted, so each
   * type may have its own URL. A suffix starting with `legacy/` marks the
   * former Garmin app of an instance moving to another (garmin-legacy.ts). Data notifications are queued and the 200
   * goes out at once: Garmin gives up after 30 seconds.
   */
  @SkipThrottle()
  @Post(['garmin/webhook/:secret', 'garmin/webhook/:secret/*path'])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Garmin notification webhook',
    description:
      'Receives Garmin notifications of every summary type, as { "<summaryType>": [entries] }, at a URL holding the webhook secret. Pings carry a callbackURL that the worker pulls with the user\'s token; data pushed in the body is ignored. Deregistrations and user permission changes are applied immediately. Answers 200 once the notifications are queued, 401 without the right secret.',
  })
  @ApiBody({
    description: 'Garmin notification body',
    schema: {
      type: 'object',
      additionalProperties: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            userId: { type: 'string' },
            callbackURL: { type: 'string', format: 'uri' },
          },
        },
      },
      example: {
        activities: [
          {
            userId: '4aacafe82427c251df9c9592d0c06768',
            callbackURL:
              'https://apis.garmin.com/wellness-api/rest/activities?uploadStartTimeInSeconds=1444937651&uploadEndTimeInSeconds=1444937902&token=XXXX',
          },
        ],
      },
    },
  })
  @ApiResponse({ status: 200, description: 'Notifications accepted' })
  @ApiResponse({ status: 401, description: 'Missing or wrong secret' })
  async garminWebhook(
    @Param('secret') secret: string,
    @Param('path') path: string | string[] | undefined,
    @Body() body: unknown,
  ) {
    if (!this.garminProviderService.verifyWebhookSecret(secret)) {
      throw new UnauthorizedException();
    }
    // The former Garmin app's URLs say so: <secret>/legacy/...
    const legacy =
      [path ?? []].flat().join('/').split('/')[0] ===
      GARMIN_LEGACY_WEBHOOK_SEGMENT;
    await this.garminProviderService.handleWebhook(body, legacy);
    return { success: true };
  }

  @SkipThrottle()
  @Post('concept2/webhook/:secret')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Concept2 result notification',
    description:
      'Queues new Concept2 results for import. The webhook URL must contain the configured secret.',
  })
  @ApiResponse({ status: 200, description: 'Notification accepted' })
  @ApiResponse({ status: 400, description: 'Invalid notification' })
  @ApiResponse({ status: 401, description: 'Missing or wrong secret' })
  async concept2Webhook(
    @Param('secret') secret: string,
    @Body() body: unknown,
  ) {
    if (!this.concept2ProviderService.verifyWebhookSecret(secret)) {
      throw new UnauthorizedException();
    }
    await this.concept2ProviderService.handleWebhook(body);
    return { success: true };
  }

  /**
   * Polar webhook handler (POST)
   * Handles all Polar webhook events (EXERCISE, SLEEP, etc.)
   */
  @SkipThrottle()
  // Polar counts any other status as a failure, 201 included: it then refuses
  // to create the webhook, and turns it off after 7 days
  @HttpCode(HttpStatus.OK)
  @Post('polar/webhook')
  @ApiOperation({
    summary: 'Polar webhook event handler',
    description:
      "Receives and processes webhook events from Polar AccessLink. Handles multiple event types: EXERCISE (new activity available), SLEEP (sleep data available), ACTIVITY_SUMMARY (activity summary data), PHYSICAL_INFORMATION (weight, heart rate settings). The webhook signature is verified using the polar-webhook-signature header. Events are processed based on the account's import preferences (activities, metrics). Only events matching enabled import types are processed.",
  })
  @ApiBody({
    description: 'Polar webhook payload',
    schema: {
      type: 'object',
      properties: {
        event: {
          type: 'string',
          enum: [
            'EXERCISE',
            'SLEEP',
            'ACTIVITY_SUMMARY',
            'PHYSICAL_INFORMATION',
            'PING',
          ],
          description: 'Type of Polar webhook event',
          example: 'EXERCISE',
        },
        user_id: {
          type: 'number',
          description: 'Polar user ID',
          example: 63661436,
        },
        entity_id: {
          type: 'string',
          nullable: true,
          description: 'Entity ID (e.g., exercise ID for EXERCISE events)',
          example: '123456789',
        },
        timestamp: {
          type: 'string',
          format: 'date-time',
          description: 'Event timestamp',
          example: '2024-01-01T00:00:00.000Z',
        },
        url: {
          type: 'string',
          format: 'uri',
          nullable: true,
          description: 'URL to fetch entity data from Polar API',
          example: 'https://www.polaraccesslink.com/v3/exercises/123456789',
        },
      },
      required: ['event'],
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Polar webhook event processed successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description:
      'Bad request - invalid payload or signature verification failed',
  })
  async polarWebhook(
    @Body() body: PolarWebhookPayload,
    @Req() request: RawBodyRequest<Request>,
    @Headers('polar-webhook-signature') signature?: string,
  ) {
    await this.polarProviderService.handleWebhook(
      body,
      request.rawBody,
      signature,
    );
    return { success: true };
  }

  /**
   * Suunto webhook handler (POST)
   * Handles workout notifications from Suunto
   * Webhook URL: POST /provider/suunto/webhook
   */
  @SkipThrottle()
  @Post('suunto/webhook')
  @ApiOperation({
    summary: 'Suunto webhook event handler',
    description:
      "Receives Suunto notifications, verifies their signature and queues the work, since Suunto waits 2 seconds for the answer: a new workout is imported, and 24/7 notifications (types prefixed with 'SUUNTO_247_') sync the days they cover. Other notifications, such as new routes, are acknowledged and ignored.",
  })
  @ApiBody({
    description: 'Suunto webhook payload',
    schema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          description: 'Event type (workout event or SUUNTO_247_* for metrics)',
          example: 'workout',
        },
        workoutKey: {
          type: 'string',
          nullable: true,
          description: 'Suunto workout key (required for workout events)',
          example: 'workout-123-abc',
        },
        workout: {
          type: 'object',
          nullable: true,
          properties: {
            workoutKey: {
              type: 'string',
              example: 'workout-123-abc',
            },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Suunto webhook processed successfully',
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        message: {
          type: 'string',
          nullable: true,
          example: null,
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description:
      'The X-HMAC-SHA256-Signature header does not match the body (checked when SUUNTO_WEBHOOK_SECRET is set)',
  })
  async suuntoWebhook(
    @Body() body: unknown,
    @Req() request: RawBodyRequest<Request>,
    @Headers('x-hmac-sha256-signature') signature?: string,
  ) {
    if (
      !this.suuntoProviderService.verifyWebhookSignature(
        request.rawBody,
        signature,
      )
    ) {
      this.logger.warn('Suunto webhook rejected: invalid signature');
      throw new UnauthorizedException('Invalid signature');
    }
    // The work is queued: a failure here (Redis down) is worth a retry
    await this.suuntoProviderService.handleWebhook(
      (body ?? {}) as SuuntoWebhookPayload,
    );
    return { success: true };
  }
}
