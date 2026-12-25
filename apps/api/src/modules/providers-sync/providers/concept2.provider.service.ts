import axios, { isAxiosError } from 'axios';
import { z } from 'zod';

import {
  BadGatewayException,
  Inject,
  Injectable,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ConnectorProvider,
  EventType,
  Prisma,
  ProviderAccount,
  SportType,
} from '@openathlete/database';
import { ApiEnvSchemaType } from '@openathlete/shared';

import { ActivityFileParserService } from '../../core/helpers/activity-file-parser.service';
import { compressActivityStream } from '../../core/helpers/activity-stream';
import { fitRecordingFields } from '../../core/helpers/fit-recording-fields';
import {
  roundCadence,
  roundEnergy,
  roundHeartrate,
  roundPower,
  roundSpeed,
} from '../../core/helpers/round-activity-values';
import { PrismaService } from '../../prisma/services/prisma.service';
import { QueueService } from '../../queue/queue.service';
import {
  BaseProviderService,
  FullImportOptions,
  FullImportResult,
  OAuthConfig,
  OAuthTokenResponse,
} from '../base';
import {
  ImportResult,
  ImportedActivity,
} from '../base/provider-import.interface';
import { providerRedirectUri } from '../base/provider-urls';
import {
  concept2Activity,
  concept2ResultSchema,
} from '../mapping/concept2.mapper';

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
const resultListSchema = z.object({
  data: z.array(concept2ResultSchema),
  meta: z
    .object({
      pagination: z.object({
        current_page: z.number().int().positive(),
        total_pages: z.number().int().nonnegative(),
      }),
    })
    .optional(),
});

@Injectable()
export class Concept2ProviderService extends BaseProviderService {
  protected readonly provider = ConnectorProvider.CONCEPT2;

  constructor(
    prisma: PrismaService,
    configService: ConfigService<ApiEnvSchemaType, true>,
    @Inject(forwardRef(() => QueueService))
    private readonly queueService: QueueService,
    private readonly activityFileParserService: ActivityFileParserService,
  ) {
    super(prisma, configService);
  }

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

  async queueFullImport(
    account: ProviderAccount,
    options: FullImportOptions,
  ): Promise<FullImportResult> {
    if (!options.since)
      throw new Error('Concept2 import requires a start date');
    const until = new Date(options.since.getTime() + 31 * 86400_000);
    const from = new Date(options.since.getTime() - 2 * 86400_000);
    const to = new Date(until.getTime() + 2 * 86400_000);
    const athlete = await this.prisma.athlete.findUniqueOrThrow({
      where: { athleteId: account.athleteId },
      select: { user: { select: { timeZone: true } } },
    });
    const accessToken = await this.getValidAccessToken(account);
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/vnd.c2logbook.v1+json',
    };
    const activities: ImportedActivity[] = [];
    let page = 1;
    let totalPages: number;
    do {
      const { data } = await axios.get<unknown>(
        'https://log.concept2.com/api/users/me/results',
        {
          headers,
          params: {
            from: from.toISOString().slice(0, 10),
            to: to.toISOString().slice(0, 10),
            number: 250,
            page,
          },
          timeout: 30000,
        },
      );
      const list = resultListSchema.parse(data);
      const pagination = list.meta?.pagination;
      if (
        (pagination && pagination.current_page !== page) ||
        (!pagination && list.data.length === 250)
      ) {
        throw new BadGatewayException('Invalid Concept2 pagination');
      }
      totalPages = pagination?.total_pages ?? page;
      for (const summary of list.data) {
        const { data: detail } = await axios.get<unknown>(
          `https://log.concept2.com/api/users/me/results/${encodeURIComponent(String(summary.id))}`,
          { headers, timeout: 30000 },
        );
        const result = z
          .object({ data: concept2ResultSchema })
          .parse(detail).data;
        if (String(result.id) !== String(summary.id)) {
          throw new BadGatewayException('Invalid Concept2 result');
        }
        const activity = concept2Activity(result, athlete.user.timeZone);
        if (
          activity.startDate >= options.since &&
          activity.startDate <= until
        ) {
          activities.push(activity);
        }
      }
      page++;
    } while (page <= totalPages);
    await this.queueService.addActivityImportJobs(account, activities, true);
    return { queuedActivities: activities.length, partial: true };
  }

  async importActivity(
    account: ProviderAccount,
    activity: ImportedActivity,
  ): Promise<ImportResult> {
    const existing = await this.prisma.eventActivity.findUnique({
      where: { externalId: activity.externalId },
    });
    if (existing) return { activity: existing, created: false };

    const result = concept2ResultSchema.parse(activity.raw);
    const accessToken = await this.getValidAccessToken(account);
    let parsed: Awaited<
      ReturnType<ActivityFileParserService['parseByFileType']>
    > | null = null;
    try {
      const { data } = await axios.get<ArrayBuffer>(
        `https://log.concept2.com/api/users/me/results/${encodeURIComponent(String(result.id))}/export/fit`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          responseType: 'arraybuffer',
          timeout: 60000,
        },
      );
      parsed = await this.activityFileParserService.parseByFileType(
        data,
        'FIT',
      );
    } catch (error) {
      if (!isAxiosError(error) || error.response?.status !== 404) throw error;
      this.logger.warn(`No Concept2 FIT file for result ${result.id}`);
    }

    const session = parsed?.fit?.sessions[0];
    const metric = (key: string) => {
      const value = session?.[key];
      return typeof value === 'number' && Number.isFinite(value) && value >= 0
        ? value
        : null;
    };
    const work = metric('totalWork');
    try {
      const saved = await this.prisma.$transaction(async (tx) => {
        const event = await tx.event.create({
          data: {
            athleteId: account.athleteId,
            name: activity.name,
            type: EventType.ACTIVITY,
            startDate: new Date(activity.startDate),
            endDate: new Date(activity.endDate),
          },
        });
        return tx.eventActivity.create({
          data: {
            eventId: event.eventId,
            provider: ConnectorProvider.CONCEPT2,
            externalId: activity.externalId,
            sport: z.nativeEnum(SportType).parse(activity.sport),
            distance: result.distance,
            movingTime: activity.duration ?? 0,
            averageSpeed:
              roundSpeed(
                activity.duration ? result.distance / activity.duration : 0,
              ) ?? 0,
            maxSpeed:
              roundSpeed(metric('enhancedMaxSpeed') ?? metric('maxSpeed')) ?? 0,
            elevationGain: 0,
            averageHeartrate:
              roundHeartrate(
                result.heart_rate?.average || metric('avgHeartRate'),
              ) ?? null,
            maxHeartrate:
              roundHeartrate(
                result.heart_rate?.max || metric('maxHeartRate'),
              ) ?? null,
            averageCadence: roundCadence(metric('avgCadence')) ?? null,
            averageWatts: roundPower(metric('avgPower')) ?? null,
            maxWatts: roundPower(metric('maxPower')) ?? null,
            kilojoules: work === null ? null : roundEnergy(work / 1000),
            ...(parsed && {
              stream: compressActivityStream(parsed.stream) as object,
              ...fitRecordingFields(parsed),
            }),
          },
        });
      });
      return { activity: saved, created: true };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const winner = await this.prisma.eventActivity.findUnique({
          where: { externalId: activity.externalId },
        });
        if (winner) return { activity: winner, created: false };
      }
      throw error;
    }
  }
}
