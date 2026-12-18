import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { ConnectorProvider } from '@openathlete/database';
import { ApiEnvSchemaType, InstanceInfoDto } from '@openathlete/shared';

import { OidcService } from '../auth/services/oidc.service';
import { emailTransportKind } from '../notification/services/email-transport.service';
import { PrismaService } from '../prisma/services/prisma.service';
import { configuredProviders } from '../providers-sync/base/provider-config';
import { StorageService } from '../stored-files/storage.service';

@ApiTags('Instance')
@Controller('instance')
export class InstanceController {
  constructor(
    private readonly config: ConfigService<ApiEnvSchemaType, true>,
    private readonly prisma: PrismaService,
    private readonly oidc: OidcService,
    private readonly storage: StorageService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'What this instance offers',
    description:
      'Public. Which optional services are configured: Google sign-in, email, and the device connectors users can connect, and who can create an account. The app hides the rest. Says nothing about how they are configured.',
  })
  @ApiResponse({
    status: 200,
    schema: {
      type: 'object',
      properties: {
        googleSignIn: { type: 'boolean' },
        email: { type: 'boolean' },
        garminPersonalApi: { type: 'boolean' },
        appleHealth: {
          type: 'boolean',
          description:
            'Takes Apple Health workouts and daily values from the iOS app',
        },
        personalEmails: {
          type: 'boolean',
          description:
            'Onboarding tips, monthly recap and news are sent: the app offers their settings',
        },
        providers: {
          type: 'array',
          items: { type: 'string', enum: Object.values(ConnectorProvider) },
        },
        oidc: {
          type: 'object',
          nullable: true,
          properties: { name: { type: 'string' } },
          description:
            'Sign-in through an OpenID Connect provider, and its name',
        },
        images: {
          type: 'boolean',
          description:
            'Images can be added to notes and messages (S3 storage configured)',
        },
        coachSearch: {
          type: 'boolean',
          description:
            'Athletes can send an "I\'m looking for a coach" request (COACH_SEARCH_NOTIFY_EMAIL is set)',
        },
        migrationHelp: {
          type: 'boolean',
          description:
            'Coaches can ask the team to move their team over with them (MIGRATION_HELP_NOTIFY_EMAIL is set)',
        },
        signup: {
          type: 'string',
          enum: ['open', 'invite', 'closed'],
          description:
            'SIGNUP_MODE, except open while the instance has no account',
        },
      },
    },
  })
  async getInstanceInfo(): Promise<InstanceInfoDto> {
    const get = (key: keyof ApiEnvSchemaType) => this.config.get(key);
    const mode = this.config.get('SIGNUP_MODE') ?? 'open';
    return {
      googleSignIn: !!get('FIREBASE_SERVICE_ACCOUNT_JSON'),
      email: !!emailTransportKind(get),
      personalEmails: !!emailTransportKind(get) && !!get('EMAIL_SIGNATURE'),
      providers: configuredProviders(get),
      garminPersonalApi: get('GARMIN_PERSONAL_API_ENABLED') === true,
      // The first account is always allowed: it is the administrator's
      signup:
        mode !== 'open' && (await this.prisma.user.count()) === 0
          ? 'open'
          : mode,
      oidc: this.oidc.info(),
      images: this.storage.isEnabled(),
      appleHealth: true,
      coachSearch: !!get('COACH_SEARCH_NOTIFY_EMAIL'),
      migrationHelp: !!get('MIGRATION_HELP_NOTIFY_EMAIL'),
    };
  }
}
