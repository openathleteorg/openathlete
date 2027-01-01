import axios, { isAxiosError } from 'axios';
import Redis from 'ioredis';
import { createHash, randomBytes } from 'node:crypto';

import {
  BadRequestException,
  Inject,
  Injectable,
  OnModuleDestroy,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';

import {
  ConnectorProvider,
  EventActivity,
  EventType,
  MetricType,
  ProviderAccount,
} from '@openathlete/database';
import { ApiEnvSchemaType } from '@openathlete/shared';

import { isRecentActivity } from 'src/common/constants/recent-activity.constant';
import { streamUpdate } from 'src/modules/core/helpers/activity-corrections';
import { fitRecordingFields } from 'src/modules/core/helpers/fit-recording-fields';
import { ActivityFileService } from 'src/modules/stored-files/activity-file.service';

import { ActivityFileParserService } from '../../core/helpers/activity-file-parser.service';
import { compressActivityStream } from '../../core/helpers/activity-stream';
import { buildFitActivityDetails } from '../../core/helpers/fit-activity-details';
import {
  extractGarminFitNutrition,
  extractGarminFitRpe,
  mapGarminActivityType,
} from '../../core/helpers/garmin';
import { savingCompletesHeartRateProfile } from '../../core/helpers/heart-rate-profile';
import {
  roundCadence,
  roundDistance,
  roundElevation,
  roundEnergy,
  roundHeartrate,
  roundMetricValue,
  roundSpeed,
} from '../../core/helpers/round-activity-values';
import {
  type TimedStage,
  type TimedValue,
  absoluteSeries,
} from '../../core/helpers/sleep-night';
import { SleepNightService } from '../../core/services/sleep-night.service';
import type {
  GarminActivityFileNotification,
  GarminActivitySummary,
  GarminBloodPressureSummary,
  GarminBodyCompositionSummary,
  GarminDailySummary,
  GarminDeregistration,
  GarminHealthSnapshotSummary,
  GarminHrvSummary,
  GarminPulseOxSummary,
  GarminRespirationSummary,
  GarminSkinTempSummary,
  GarminSleepSummary,
  GarminUserMetricsSummary,
  GarminUserPermissionsChange,
} from '../../core/types/connector';
import { PrismaService } from '../../prisma/services/prisma.service';
import {
  GarminNotificationJobData,
  QueueService,
} from '../../queue/queue.service';
import {
  BaseProviderService,
  FullImportResult,
  OAuthConfig,
  OAuthTokenResponse,
  isRefreshTokenRejected,
} from '../base';
import {
  ImportResult,
  ImportedActivity,
  ProviderImportCapability,
} from '../base';
import { providerRedirectUri } from '../base/provider-urls';
import { matchesWebhookSecret } from '../base/webhook-secret';
import { GarminActivityNotSavedError } from '../errors/garmin-activity-not-saved.error';
import { InvalidRefreshTokenError } from '../errors/invalid-refresh-token.error';
import { ProviderRateLimitError } from '../errors/provider-rate-limit.error';
import {
  garminAccountsOfApp,
  garminLegacyClient,
  garminLegacyUntil,
  isGarminLegacyAccount,
} from '../garmin-legacy';
import {
  GarminDailyPartial,
  GarminMetricRecord,
  aggregateGarminPartials,
  garminDailyHeartRate,
  garminLocalDay,
  garminNightHrv,
  garminNightWindow,
  garminPulseOxPartials,
  garminRespirationPartials,
  mapGarminBloodPressures,
  mapGarminBodyComps,
  mapGarminDailies,
  mapGarminHealthSnapshots,
  mapGarminHrv,
  mapGarminSkinTemps,
  mapGarminSleeps,
  mapGarminUserMetrics,
} from '../mapping/garmin-health.mapper';

const GARMIN_API_HOST = 'apis.garmin.com';
const GARMIN_USER_API = `https://${GARMIN_API_HOST}/partner-gateway/rest/user`;
const GARMIN_TRAINING_API = `https://${GARMIN_API_HOST}/training-api`;

/**
 * How far back a backfill may start: Garmin refuses any start before 31
 * days ago ("before min start time"). The hour of margin covers clock skew.
 */
const BACKFILL_WINDOW_SECONDS = 31 * 24 * 60 * 60 - 3600;

/** Health summaries a backfill asks for: what a night is made of */
const HEALTH_BACKFILL_TYPES = ['dailies', 'sleeps', 'hrv'] as const;

/** Between two reads of the permissions of a registration Garmin is still making */
const PERMISSIONS_RETRY_MS = 2000;

/** Between two accounts of the former Garmin app ended at its last day */
const LEGACY_RETIRE_PAUSE_MS = 1500;

/** Permissions a Garmin user grants, stored in `scopes` with this prefix */
const PERMISSIONS_PREFIX = 'permissions:';

/** Activity summary types: both carry activity summaries */
const ACTIVITY_SUMMARY_TYPES = new Set([
  'activities',
  'manuallyUpdatedActivities',
]);

/**
 * Summary types that are answered (pulled) without being saved: epochs are
 * already aggregated in dailies, activity details duplicate the activity
 * file, and Move IQ events are not workouts. Their pushed data is dropped
 * before queueing, as it can weigh megabytes.
 */
const ANSWER_ONLY_TYPES = new Set([
  'epochs',
  'activityDetails',
  'moveIQActivities',
  'stressDetails',
  'mct',
]);

/** Daily partials stay long enough for Garmin's late updates */
const DAILY_PARTIALS_TTL_SECONDS = 14 * 24 * 3600;

interface Summary {
  [field: string]: unknown;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Garmin explains its 4xx in { errorMessage } */
function garminErrorMessage(error: unknown): string {
  if (!isAxiosError(error)) return String(error);
  const data: unknown = error.response?.data;
  if (isObject(data) && typeof data.errorMessage === 'string') {
    return data.errorMessage;
  }
  // OAuth errors: invalid_grant says more than the status
  if (isObject(data) && typeof data.error === 'string') {
    return `${error.message}: ${data.error}`;
  }
  // Activity files are requested as binary, so is their error body
  if (data instanceof ArrayBuffer || Buffer.isBuffer(data)) {
    return Buffer.from(data as ArrayBuffer)
      .toString('utf8')
      .slice(0, 300);
  }
  return error.message;
}

/**
 * Reads the end timestamp (in seconds) of the conflicting backfill window
 * from Garmin's 409 message:
 * `[<uuid>]duplicate backfill processed at ... [<start> to <end>]`
 */
function parseBackfillConflictEnd(message: string): number | null {
  const match = message.match(
    /\bto\s+(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)/i,
  );
  if (!match) return null;
  const parsed = Date.parse(match[1]);
  return Number.isNaN(parsed) ? null : Math.floor(parsed / 1000);
}

export function parseGarminPermissions(
  scopes?: string | null,
): string[] | null {
  if (!scopes?.startsWith(PERMISSIONS_PREFIX)) return null;
  return scopes.slice(PERMISSIONS_PREFIX.length).split(' ').filter(Boolean);
}

/**
 * Whether the user lets Garmin send us their history: without it, a backfill
 * is refused (412). Permissions not stored yet (older connections) leave the
 * answer to Garmin.
 */
export function garminSharesHistory(scopes?: string | null): boolean {
  const permissions = parseGarminPermissions(scopes);
  return !permissions || permissions.includes('HISTORICAL_DATA_EXPORT');
}

export function formatGarminPermissions(permissions: string[]): string {
  return `${PERMISSIONS_PREFIX}${permissions.join(' ')}`;
}

/**
 * Splits a Garmin webhook body into one job per entry. Garmin sends every
 * summary type to its configured URL, as `{ "<summaryType>": [entries] }`,
 * with a callback URL (ping) or the data itself (push, which the job ignores).
 */
export function parseGarminNotifications(
  body: unknown,
  legacy = false,
): GarminNotificationJobData[] {
  if (!isObject(body)) return [];
  const notifications: GarminNotificationJobData[] = [];
  for (const [summaryType, entries] of Object.entries(body)) {
    if (
      !Array.isArray(entries) ||
      summaryType === 'deregistrations' ||
      summaryType === 'userPermissionsChange'
    ) {
      continue;
    }
    for (const entry of entries) {
      if (!isObject(entry) || typeof entry.userId !== 'string') continue;
      const callbackURL =
        typeof entry.callbackURL === 'string' ? entry.callbackURL : undefined;
      notifications.push({
        summaryType,
        userId: entry.userId,
        callbackURL,
        entry: callbackURL || !ANSWER_ONLY_TYPES.has(summaryType) ? entry : {},
        legacy,
      });
    }
  }
  return notifications;
}

/** Garmin activity summary to the activity the import job saves */
export function toImportedGarminActivity(
  activity: GarminActivitySummary,
): ImportedActivity | null {
  const externalId = activity.activityId ?? activity.summaryId;
  if (
    externalId === undefined ||
    externalId === null ||
    !Number.isFinite(activity.startTimeInSeconds)
  ) {
    return null;
  }
  // Timestamps are UTC; startTimeOffsetInSeconds only gives the device's
  // local time, which the app derives from the athlete's time zone
  const startDate = new Date(activity.startTimeInSeconds * 1000);
  return {
    externalId: String(externalId),
    name: activity.activityName || '',
    startDate,
    endDate: new Date(
      startDate.getTime() + (activity.durationInSeconds ?? 0) * 1000,
    ),
    sport: mapGarminActivityType(activity.activityType),
    distance: activity.distanceInMeters,
    duration: activity.durationInSeconds,
    raw: activity,
  };
}

function activityMetrics(summary: GarminActivitySummary) {
  // Garmin counts the steps of both feet; averageCadence counts one foot, as
  // FIT files and streams do
  const runCadence = summary.averageRunCadenceInStepsPerMinute;
  const cadence =
    summary.averageBikeCadenceInRoundsPerMinute ??
    (runCadence == null ? undefined : runCadence / 2) ??
    summary.averageSwimCadenceInStrokesPerMinute;
  return {
    distance: roundDistance(summary.distanceInMeters || 0),
    elevationGain: roundElevation(summary.totalElevationGainInMeters || 0),
    movingTime: summary.durationInSeconds ?? 0,
    averageSpeed: roundSpeed(summary.averageSpeedInMetersPerSecond || 0) ?? 0,
    maxSpeed: roundSpeed(summary.maxSpeedInMetersPerSecond || 0) ?? 0,
    averageCadence:
      cadence === undefined ? undefined : (roundCadence(cadence) ?? undefined),
    averageHeartrate: roundHeartrate(summary.averageHeartRateInBeatsPerMinute),
    maxHeartrate: roundHeartrate(summary.maxHeartRateInBeatsPerMinute),
    kilojoules: summary.activeKilocalories
      ? roundEnergy(summary.activeKilocalories * 4.184)
      : undefined,
    sport: mapGarminActivityType(summary.activityType),
    deviceName: garminDeviceName(summary.deviceName),
  };
}

/**
 * The model Garmin names, for the "Garmin Forerunner 965" attribution its
 * brand guidelines require. Manual activities say "unknown": the
 * attribution then falls back to "Garmin".
 */
export function garminDeviceName(name: string | undefined): string | null {
  const trimmed = name?.trim().replace(/^garmin\s+/i, '');
  if (!trimmed || trimmed.toLowerCase() === 'unknown') return null;
  return trimmed.slice(0, 100);
}

@Injectable()
export class GarminProviderService
  extends BaseProviderService
  implements ProviderImportCapability, OnModuleDestroy
{
  protected readonly provider = ConnectorProvider.GARMIN;
  private redis: Redis | null = null;

  constructor(
    prisma: PrismaService,
    configService: ConfigService<ApiEnvSchemaType, true>,
    @Inject(forwardRef(() => QueueService))
    private readonly queueService: QueueService,
    private readonly activityFileParserService: ActivityFileParserService,
    @Optional()
    @Inject(forwardRef(() => SleepNightService))
    private readonly sleepNights?: SleepNightService,
    @Optional() private readonly files?: ActivityFileService,
  ) {
    super(prisma, configService);
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => undefined);
  }

  protected get oauthConfig(): OAuthConfig {
    return {
      authorizationUrl: 'https://connect.garmin.com/oauth2Confirm',
      tokenUrl: 'https://diauth.garmin.com/di-oauth2-service/oauth/token',
      clientId: this.configService.get('GARMIN_CLIENT_ID') || '',
      clientSecret: this.configService.get('GARMIN_CLIENT_SECRET') || '',
      redirectUri: providerRedirectUri(
        this.configService.get('GARMIN_REDIRECT_URI'),
        this.configService.get('APP_URL'),
        'garmin',
      ),
      scopes: [],
    };
  }

  private getRedis(): Redis {
    if (!this.redis) {
      const redisUrl = this.configService.get('REDIS_URL');
      this.redis = redisUrl
        ? new Redis(redisUrl, { maxRetriesPerRequest: null })
        : new Redis({
            host: 'localhost',
            port: 6379,
            maxRetriesPerRequest: null,
          });
    }
    return this.redis;
  }

  // ---------------------------------------------------------------------------
  // OAuth 2.0 with PKCE
  // ---------------------------------------------------------------------------

  getAuthorizationUriWithPKCE(state?: string): {
    uri: string;
    codeVerifier: string;
  } {
    const codeVerifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: this.oauthConfig.clientId,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      ...(this.oauthConfig.redirectUri && {
        redirect_uri: this.oauthConfig.redirectUri,
      }),
      ...(state && { state }),
    });
    return {
      uri: `${this.oauthConfig.authorizationUrl}?${params.toString()}`,
      codeVerifier,
    };
  }

  override getAuthorizationUri(state?: string): string {
    return this.getAuthorizationUriWithPKCE(state).uri;
  }

  override async exchangeCodeForTokens(
    code: string,
    codeVerifier?: string,
  ): Promise<OAuthTokenResponse> {
    if (!codeVerifier) {
      throw new BadRequestException(
        'PKCE code_verifier is required for Garmin OAuth token exchange',
      );
    }
    return this.requestToken({
      grant_type: 'authorization_code',
      code,
      code_verifier: codeVerifier,
      ...(this.oauthConfig.redirectUri && {
        redirect_uri: this.oauthConfig.redirectUri,
      }),
    });
  }

  /**
   * Garmin refuses a refresh token presented by another app than the one
   * that issued it ("Wrong client for this refresh token"): the account says
   * which app that was.
   */
  override async refreshAccessToken(
    refreshToken: string,
    account?: ProviderAccount,
  ): Promise<OAuthTokenResponse> {
    return this.requestToken(
      { grant_type: 'refresh_token', refresh_token: refreshToken },
      account,
    );
  }

  private async requestToken(
    params: Record<string, string>,
    account?: ProviderAccount,
  ): Promise<OAuthTokenResponse> {
    const legacy =
      account && isGarminLegacyAccount(account, this.configService)
        ? garminLegacyClient(this.configService)
        : null;
    const { data } = await axios.post<OAuthTokenResponse>(
      this.oauthConfig.tokenUrl,
      new URLSearchParams({
        client_id: legacy?.clientId ?? this.oauthConfig.clientId,
        client_secret: legacy?.clientSecret ?? this.oauthConfig.clientSecret,
        ...params,
      }).toString(),
      {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 15000,
      },
    );
    return data;
  }

  /**
   * Garmin access tokens last 24 hours. They are refreshed ten minutes early,
   * so a request never fails on an expired token: a 401 followed by a retry
   * would count as an extra, unprompted pull.
   */
  private expiryFromNow(expiresIn?: number): Date | null {
    return expiresIn
      ? new Date(Date.now() + Math.max(0, expiresIn - 600) * 1000)
      : null;
  }

  override async saveProviderAccount(params: {
    athleteId: number;
    accessToken: string;
    refreshToken: string;
    expiresIn?: number;
    scopes?: string;
    externalUserId?: string;
    oauthClientId?: string;
  }): Promise<ProviderAccount> {
    return super.saveProviderAccount({
      ...params,
      expiresIn: params.expiresIn
        ? Math.max(0, params.expiresIn - 600)
        : undefined,
    });
  }

  override async getValidAccessToken(
    account: ProviderAccount,
  ): Promise<string> {
    if (
      account.accessToken &&
      account.expiresAt &&
      Date.now() < account.expiresAt.getTime() - 60_000
    ) {
      return account.accessToken;
    }

    // Another job may have refreshed it meanwhile: Garmin rotates refresh
    // tokens, so refreshing again with the old one would fail
    const stored = await this.prisma.providerAccount.findUnique({
      where: { providerAccountId: account.providerAccountId },
    });
    if (
      stored?.accessToken &&
      stored.expiresAt &&
      Date.now() < stored.expiresAt.getTime() - 60_000
    ) {
      Object.assign(account, stored);
      return stored.accessToken;
    }

    const refreshToken = stored?.refreshToken ?? account.refreshToken;
    if (!refreshToken) {
      throw new Error(`No refresh token available for ${this.provider}`);
    }

    const tokenResponse = await this.refreshAccessToken(
      refreshToken,
      stored ?? account,
    );
    const updated = await this.prisma.providerAccount.update({
      where: { providerAccountId: account.providerAccountId },
      data: {
        accessToken: tokenResponse.access_token,
        refreshToken: tokenResponse.refresh_token ?? refreshToken,
        expiresAt: this.expiryFromNow(tokenResponse.expires_in),
      },
    });
    Object.assign(account, updated);
    return tokenResponse.access_token;
  }

  // ---------------------------------------------------------------------------
  // User endpoints
  // ---------------------------------------------------------------------------

  async getUserId(accessToken: string): Promise<string | null> {
    try {
      const { data } = await axios.get<{ userId?: string }>(
        `${GARMIN_USER_API}/id`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: 15000,
        },
      );
      return data.userId || null;
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 404) {
        return null;
      }
      throw error;
    }
  }

  async getUserPermissions(accessToken: string): Promise<string[]> {
    const { data } = await axios.get<unknown>(
      `${GARMIN_USER_API}/permissions`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 15000,
      },
    );
    if (Array.isArray(data)) {
      return data.filter((item): item is string => typeof item === 'string');
    }
    if (isObject(data) && Array.isArray(data.permissions)) {
      return data.permissions.filter(
        (item): item is string => typeof item === 'string',
      );
    }
    return [];
  }

  /**
   * The user's Garmin permissions. They are stored at connection and kept
   * up to date by the user permissions webhook, so exports don't spend an
   * API call on them each time.
   */
  async getAccountPermissions(account: ProviderAccount): Promise<string[]> {
    const stored = parseGarminPermissions(account.scopes);
    if (stored) return stored;

    const permissions = await this.getUserPermissions(
      await this.getValidAccessToken(account),
    );
    await this.prisma.providerAccount.update({
      where: { providerAccountId: account.providerAccountId },
      data: { scopes: formatGarminPermissions(permissions) },
    });
    account.scopes = formatGarminPermissions(permissions);
    return permissions;
  }

  /**
   * Removes the user's registration, so Garmin stops sending their data.
   * Garmin requires it whenever the user disconnects or deletes their
   * account here.
   */
  async deleteUserRegistration(account: ProviderAccount): Promise<void> {
    // getValidAccessToken refuses a revoked account, which stays registered
    // at Garmin until this call
    const accessToken =
      account.status !== 'active' && account.refreshToken
        ? (await this.refreshAccessToken(account.refreshToken, account))
            .access_token
        : await this.getValidAccessToken(account);
    try {
      await axios.delete(`${GARMIN_USER_API}/registration`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 15000,
      });
    } catch (error) {
      // Already deregistered
      if (isAxiosError(error) && error.response?.status === 404) return;
      throw error;
    }
  }

  /**
   * Disconnects the account here and at Garmin. A failure at Garmin keeps the
   * refresh token, the only way to deregister: the next notification or
   * account deletion tries again. Otherwise the tokens are forgotten.
   */
  async disconnect(account: ProviderAccount): Promise<void> {
    let keepRefreshToken = false;
    try {
      await this.deleteUserRegistration(account);
    } catch (error) {
      this.logger.error(
        `Failed to delete Garmin user registration for account ${account.providerAccountId}: ${garminErrorMessage(error)}`,
      );
      keepRefreshToken =
        !(error instanceof InvalidRefreshTokenError) &&
        !isRefreshTokenRejected(error);
    }
    await this.revokeLocally(account.providerAccountId, keepRefreshToken);
  }

  private revokeLocally(providerAccountId: number, keepRefreshToken = false) {
    return this.prisma.providerAccount.update({
      where: { providerAccountId },
      data: {
        status: 'revoked',
        accessToken: '',
        ...(keepRefreshToken ? {} : { refreshToken: null }),
        expiresAt: null,
      },
    });
  }

  async connect(
    code: string,
    codeVerifier: string,
    athleteId: number,
  ): Promise<ProviderAccount> {
    const tokenResponse = await this.exchangeCodeForTokens(code, codeVerifier);

    // Notifications only name the Garmin user id: without it none of this
    // user's data could be matched to the athlete
    const userId = await this.getUserId(tokenResponse.access_token);
    if (!userId) {
      throw new BadRequestException(
        'Garmin did not complete the authorization. Please connect again.',
      );
    }

    // Garmin needs a few seconds after the consent before it answers for a
    // new registration (403 until then): without the permissions, an account
    // connected again would keep those of its former connection
    let permissions: string[] | null = null;
    for (let attempt = 1; !permissions && attempt <= 3; attempt++) {
      if (attempt > 1) {
        await new Promise((resolve) =>
          setTimeout(resolve, PERMISSIONS_RETRY_MS),
        );
      }
      try {
        permissions = await this.getUserPermissions(tokenResponse.access_token);
      } catch (error) {
        this.logger.warn(
          `Could not read Garmin permissions at connection (attempt ${attempt}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    const former = await this.prisma.providerAccount.findFirst({
      where: { athleteId, provider: ConnectorProvider.GARMIN },
    });
    if (former && isGarminLegacyAccount(former, this.configService)) {
      await this.retireLegacyConnection(former);
    }

    // A Garmin user connected to another athlete moves here: notifications
    // would otherwise be matched to whichever account was found first
    await this.prisma.providerAccount.updateMany({
      where: {
        provider: ConnectorProvider.GARMIN,
        externalUserId: userId,
        athleteId: { not: athleteId },
        status: 'active',
      },
      data: { status: 'revoked', accessToken: '', refreshToken: null },
    });

    return this.saveProviderAccount({
      athleteId,
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token || '',
      expiresIn: tokenResponse.expires_in,
      scopes: permissions ? formatGarminPermissions(permissions) : undefined,
      externalUserId: userId,
      oauthClientId: this.oauthConfig.clientId,
    });
  }

  /**
   * Ends what the former Garmin app holds for an athlete who just connected
   * through the current one. The current app cannot touch the workouts the
   * former one sent (403), so they are removed with the former app's token
   * and their exports forgotten: the next export sends them again. Then the
   * former registration goes, or both apps would notify of the same data.
   * Nothing here may stop the new connection.
   */
  private async retireLegacyConnection(former: ProviderAccount): Promise<void> {
    const exported = {
      athleteId: former.athleteId,
      provider: ConnectorProvider.GARMIN,
    };
    try {
      if (former.refreshToken) {
        const accessToken =
          former.status === 'active'
            ? await this.getValidAccessToken(former)
            : (await this.refreshAccessToken(former.refreshToken, former))
                .access_token;
        const headers = { Authorization: `Bearer ${accessToken}` };
        const upcoming = await this.prisma.providerWorkoutExport.findMany({
          where: {
            ...exported,
            externalId: { not: null },
            plannedDate: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
          },
          select: { externalId: true },
        });
        for (const { externalId } of upcoming) {
          await axios
            .delete(`${GARMIN_TRAINING_API}/workout/v2/${externalId}`, {
              headers,
              timeout: 15000,
            })
            .catch((error) =>
              this.logger.warn(
                `Could not remove workout ${externalId} of the former Garmin app: ${garminErrorMessage(error)}`,
              ),
            );
        }
        await axios
          .delete(`${GARMIN_USER_API}/registration`, {
            headers,
            timeout: 15000,
          })
          .catch((error) => {
            if (!isAxiosError(error) || error.response?.status !== 404) {
              throw error;
            }
          });
      }
    } catch (error) {
      this.logger.error(
        `Could not end the former Garmin app's registration of account ${former.providerAccountId}: ${garminErrorMessage(error)}`,
      );
    }
    await this.prisma.providerWorkoutExport.deleteMany({ where: exported });
  }

  /**
   * Once GARMIN_LEGACY_UNTIL has passed, the connections still made through
   * the former Garmin app end, as their users were told: each is
   * deregistered at Garmin with that app's credentials while they still
   * work, and its user hears that the connection was lost. Returns how many.
   */
  @Cron('40 3 * * *', { timeZone: 'UTC' })
  async retireLegacyAccounts(now = new Date()): Promise<number> {
    // The API and the worker run the same image: the worker does it
    if (this.configService.get('ENABLE_ACTIVITY_IMPORT') !== true) return 0;
    const until = garminLegacyUntil(this.configService);
    if (!until || now.toISOString().slice(0, 10) <= until) return 0;

    const accounts = await this.prisma.providerAccount.findMany({
      where: {
        provider: ConnectorProvider.GARMIN,
        status: 'active',
        ...garminAccountsOfApp(this.configService, true),
      },
    });
    for (const [index, account] of accounts.entries()) {
      // The former app is an evaluation one: 100 calls a minute for everyone
      if (index > 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, LEGACY_RETIRE_PAUSE_MS),
        );
      }
      await this.disconnect(account);
    }
    if (accounts.length > 0) {
      this.logger.log(
        `${accounts.length} Garmin connection(s) of the former app ended after ${until}`,
      );
    }
    return accounts.length;
  }

  // ---------------------------------------------------------------------------
  // Historical import
  // ---------------------------------------------------------------------------

  /**
   * Garmin forbids pulling data outside of its notifications. History comes
   * from a backfill request: Garmin then sends the past activities through
   * the usual pings. Garmin serves the last 31 days only; older activities
   * come from the user's Garmin data export, imported as files.
   */
  async queueFullImport(account: ProviderAccount): Promise<FullImportResult> {
    const permissions = await this.getAccountPermissions(account);
    if (permissions.length > 0 && !permissions.includes('ACTIVITY_EXPORT')) {
      throw new BadRequestException(
        'Garmin does not allow exporting activities for this account. Please allow activity sharing in Garmin Connect.',
      );
    }

    const end = Math.floor(Date.now() / 1000);
    const start = end - BACKFILL_WINDOW_SECONDS;
    const accessToken = await this.getValidAccessToken(account);
    await this.requestBackfill('activities', accessToken, start, end);
    if (account.importMetricsEnabled) {
      // The month of nights and their heart rate, through the usual pings.
      // A refusal there never holds back the activities
      for (const summaryType of HEALTH_BACKFILL_TYPES) {
        await this.requestBackfill(summaryType, accessToken, start, end).catch(
          (error: unknown) =>
            this.logger.warn(
              `Garmin ${summaryType} backfill for account ${account.providerAccountId} failed: ${
                error instanceof Error ? error.message : String(error)
              }`,
            ),
        );
      }
    }
    return { queuedActivities: 0, backfillRequested: true };
  }

  private async requestBackfill(
    summaryType: string,
    accessToken: string,
    start: number,
    end: number,
    retryOnConflict = true,
  ): Promise<void> {
    try {
      await axios.get(
        `https://${GARMIN_API_HOST}/wellness-api/rest/backfill/${summaryType}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          params: {
            summaryStartTimeInSeconds: start,
            summaryEndTimeInSeconds: end,
          },
          timeout: 15000,
        },
      );
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined;
      // Garmin rejects the whole window with 409 if part of it overlaps an
      // earlier backfill (`{"errorMessage":"... [<start> to <end>]"}`):
      // advance past the conflicting window to backfill the remaining gap
      if (status === 409) {
        const conflictEnd = retryOnConflict
          ? parseBackfillConflictEnd(garminErrorMessage(error))
          : null;
        if (conflictEnd && conflictEnd > start && conflictEnd < end) {
          await this.requestBackfill(
            summaryType,
            accessToken,
            conflictEnd,
            end,
            false,
          );
        }
        return;
      }
      if (status === 429) {
        const retryAfter = Number(
          isAxiosError(error) ? error.response?.headers['retry-after'] : NaN,
        );
        throw new ProviderRateLimitError(
          'Garmin',
          Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : undefined,
        );
      }
      // The user does not share their history with us (412), or Garmin
      // refuses the request (400): retrying would not change it
      if (status === 412) {
        throw new BadRequestException(
          'This Garmin user does not share their history with OpenAthlete',
        );
      }
      if (status === 400) {
        throw new BadRequestException(
          `Garmin refused the backfill: ${garminErrorMessage(error)}`,
        );
      }
      throw error;
    }
  }

  /** Not used: Garmin only allows pulls answering its notifications. */
  async importActivities(): Promise<ImportedActivity[]> {
    return [];
  }

  // ---------------------------------------------------------------------------
  // Notifications
  // ---------------------------------------------------------------------------

  /**
   * Accepts any Garmin webhook body. Deregistrations and permission changes
   * are applied at once; data notifications are queued, so the webhook
   * answers within Garmin's 30 seconds.
   */
  /**
   * Whether a notification comes from Garmin, which signs nothing: the URL
   * set in its endpoint configuration carries GARMIN_WEBHOOK_SECRET as a path
   * segment. Without the variable every notification is refused, since an
   * unchecked one can revoke a connection or change its permissions.
   */
  verifyWebhookSecret(received: string | undefined): boolean {
    const secret = this.configService.get('GARMIN_WEBHOOK_SECRET');
    if (!secret) {
      this.logger.warn(
        'GARMIN_WEBHOOK_SECRET is not set: Garmin notification refused',
      );
      return false;
    }
    return matchesWebhookSecret(received, secret);
  }

  /**
   * `legacy`: the notification came through the former Garmin app's URLs.
   * Each app speaks for the accounts connected through it only: a user who
   * moved to the current app is deregistered from the former one, which
   * must not revoke their new connection.
   */
  async handleWebhook(body: unknown, legacy = false): Promise<void> {
    if (!isObject(body)) return;

    if (Array.isArray(body.deregistrations)) {
      await this.handleDeregistrations(
        body.deregistrations as GarminDeregistration[],
        legacy,
      );
    }
    if (Array.isArray(body.userPermissionsChange)) {
      await this.handlePermissionChanges(
        body.userPermissionsChange as GarminUserPermissionsChange[],
        legacy,
      );
    }
    await this.queueService.addGarminNotificationJobs(
      parseGarminNotifications(body, legacy),
    );
  }

  private async handleDeregistrations(
    entries: GarminDeregistration[],
    legacy: boolean,
  ) {
    for (const entry of entries) {
      if (!entry?.userId) continue;
      const { count } = await this.prisma.providerAccount.updateMany({
        where: {
          provider: ConnectorProvider.GARMIN,
          externalUserId: entry.userId,
          status: 'active',
          ...garminAccountsOfApp(this.configService, legacy),
        },
        data: {
          status: 'revoked',
          accessToken: '',
          refreshToken: null,
          expiresAt: null,
        },
      });
      this.logger.log(
        `Garmin user ${entry.userId} deregistered (${count} account(s) revoked)`,
      );
    }
  }

  private async handlePermissionChanges(
    entries: GarminUserPermissionsChange[],
    legacy: boolean,
  ) {
    for (const entry of entries) {
      if (!entry?.userId || !Array.isArray(entry.permissions)) continue;
      const { count } = await this.prisma.providerAccount.updateMany({
        where: {
          provider: ConnectorProvider.GARMIN,
          externalUserId: entry.userId,
          ...garminAccountsOfApp(this.configService, legacy),
        },
        data: { scopes: formatGarminPermissions(entry.permissions) },
      });
      this.logger.log(
        `Garmin permissions of user ${entry.userId} changed to [${entry.permissions.join(', ')}] (${count} account(s))`,
      );
    }
  }

  private async findAccount(userId: string): Promise<ProviderAccount | null> {
    const accounts = await this.prisma.providerAccount.findMany({
      where: { provider: ConnectorProvider.GARMIN, externalUserId: userId },
      orderBy: { updatedAt: 'desc' },
    });
    return (
      accounts.find((account) => account.status === 'active') ??
      accounts[0] ??
      null
    );
  }

  /**
   * Answers one notification. Garmin counts every ping whose callback URL is
   * not pulled as unanswered, so it is pulled even when nothing is saved:
   * import turned off, or a user disconnected here.
   */
  async processNotification(
    notification: GarminNotificationJobData,
    { lastAttempt }: { lastAttempt: boolean },
  ): Promise<void> {
    const { summaryType, userId, callbackURL } = notification;
    const found = await this.findAccount(userId);
    // The other Garmin app's notification about this user (connected again
    // through the current app, still registered with the former one): its
    // callback only opens with that app's token. Answered as an unknown user
    // (a job queued before the apps were told apart says nothing: it goes on)
    const stored =
      found &&
      notification.legacy !== undefined &&
      garminLegacyClient(this.configService) &&
      isGarminLegacyAccount(found, this.configService) !== notification.legacy
        ? null
        : found;
    const account = stored?.status === 'active' ? stored : null;

    if (stored && !account && stored.refreshToken) {
      // Still registered at Garmin though disconnected here (the disconnect
      // could not reach Garmin): deregister so its data stops coming
      await this.disconnect(stored);
    }

    if (summaryType === 'activityFiles') {
      await this.processActivityFile(notification, account, lastAttempt);
      return;
    }

    // Pushed data is never trusted: only a pull, made with the user's own
    // token, says what Garmin holds for them
    if (!callbackURL) {
      this.logger.debug(
        `Garmin ${summaryType} notification without callbackURL ignored: set the summary type to Ping`,
      );
      return;
    }
    const summaries = await this.pullSummaries(
      callbackURL,
      account,
      summaryType,
    );

    if (!account) {
      this.logger.debug(
        `Garmin ${summaryType} notification answered for ${stored ? 'disconnected' : 'unknown'} user ${userId}; nothing saved`,
      );
      return;
    }

    if (ACTIVITY_SUMMARY_TYPES.has(summaryType)) {
      await this.saveActivitySummaries(
        account,
        summaries as unknown as GarminActivitySummary[],
        summaryType === 'manuallyUpdatedActivities',
      );
    } else if (!ANSWER_ONLY_TYPES.has(summaryType)) {
      await this.saveHealthSummaries(account, summaryType, summaries);
    }
  }

  private getSafeGarminCallbackUrl(callbackURL: string): string {
    let url: URL;
    try {
      url = new URL(callbackURL);
    } catch {
      throw new BadRequestException('Invalid Garmin callbackURL');
    }
    // Callback URLs come from unauthenticated webhook bodies and may be
    // fetched with the user's token: only ever send requests to Garmin
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      (url.port && url.port !== '443') ||
      url.hostname !== GARMIN_API_HOST
    ) {
      throw new BadRequestException('Invalid Garmin callbackURL');
    }
    return `https://${GARMIN_API_HOST}${url.pathname}${url.search}`;
  }

  /**
   * Pulls a callback URL as Garmin built it, `token` parameter included,
   * authorized with the user's access token: Garmin answers 400 to a pull
   * carrying the pull token alone. Without an account (a user unknown
   * here), the pull token is all there is to answer the ping with.
   */
  private async pullCallback<T>(
    callbackURL: string,
    account: ProviderAccount | null,
    responseType: 'json' | 'arraybuffer',
  ): Promise<T> {
    const url = this.getSafeGarminCallbackUrl(callbackURL);
    const headers: Record<string, string> = account
      ? { Authorization: `Bearer ${await this.getValidAccessToken(account)}` }
      : {};
    const { data } = await axios.get<T>(url, {
      headers,
      responseType,
      timeout: responseType === 'arraybuffer' ? 120_000 : 45_000,
    });
    return data;
  }

  private async pullSummaries(
    callbackURL: string,
    account: ProviderAccount | null,
    summaryType: string,
  ): Promise<Summary[]> {
    try {
      const data = await this.pullCallback<unknown>(
        callbackURL,
        account,
        'json',
      );
      if (Array.isArray(data)) return data.filter(isObject);
      return isObject(data) ? [data] : [];
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined;
      // A refused request (400, 401) is a fault on our side: the job fails
      // loudly and retries while the callback lasts (7 days), instead of
      // dropping the data unseen
      if (account && (status === 400 || status === 401)) throw error;
      // Other 4xx won't change on retry: the summary type is not shared
      // (412), the user is gone (403), the data expired (410)...
      if (status && status >= 400 && status < 500 && status !== 429) {
        // Without an account Garmin always refuses the pull: its pings for
        // users unknown here are routine, not a fault worth a warning
        this.logger[account ? 'warn' : 'debug'](
          `Garmin ${summaryType} callback answered ${status}${account ? ` for account ${account.providerAccountId}` : ''}: ${garminErrorMessage(error)}`,
        );
        return [];
      }
      throw error;
    }
  }

  // ---------------------------------------------------------------------------
  // Activities
  // ---------------------------------------------------------------------------

  private async saveActivitySummaries(
    account: ProviderAccount,
    summaries: GarminActivitySummary[],
    manuallyUpdated: boolean,
  ): Promise<void> {
    if (!account.importActivitiesEnabled) return;

    // A multisport parent repeats its legs, which come as their own
    // activities: importing it would count the training twice
    const activities = summaries
      .filter((summary) => !summary.isParent)
      .map(toImportedGarminActivity)
      .filter((activity): activity is ImportedActivity => activity !== null);
    if (activities.length === 0) return;

    const existing = await this.prisma.eventActivity.findMany({
      where: {
        provider: ConnectorProvider.GARMIN,
        externalId: { in: activities.map((activity) => activity.externalId) },
        event: { athleteId: account.athleteId },
      },
      select: { externalId: true, eventActivityId: true, eventId: true },
    });
    const existingById = new Map(
      existing.map((activity) => [activity.externalId, activity]),
    );

    if (manuallyUpdated) {
      for (const activity of activities) {
        const saved = existingById.get(activity.externalId);
        if (saved?.eventId) {
          await this.updateActivityFromSummary(
            saved.eventActivityId,
            saved.eventId,
            activity,
          );
        }
      }
    }

    const newActivities = activities.filter(
      (activity) => !existingById.has(activity.externalId),
    );
    // Older activities come from a backfill: they are imported as history
    const now = Date.now();
    const isRecent = (activity: ImportedActivity) =>
      isRecentActivity(new Date(activity.startDate), now);
    await this.queueService.addActivityImportJobs(
      account,
      newActivities.filter(isRecent),
      false,
    );
    await this.queueService.addActivityImportJobs(
      account,
      newActivities.filter((activity) => !isRecent(activity)),
      true,
    );
  }

  /** An activity edited in Garmin Connect: its new summary replaces ours */
  private async updateActivityFromSummary(
    eventActivityId: number,
    eventId: number,
    activity: ImportedActivity,
  ) {
    const summary = activity.raw as GarminActivitySummary;
    await this.prisma.$transaction([
      this.prisma.event.update({
        where: { eventId },
        data: {
          ...(activity.name && { name: activity.name }),
          startDate: activity.startDate,
          endDate: activity.endDate,
        },
      }),
      this.prisma.eventActivity.update({
        where: { eventActivityId },
        data: activityMetrics(summary),
      }),
    ]);
    await this.queueService.addActivityProcessingJob(eventActivityId, eventId);
  }

  async importActivity(
    account: ProviderAccount,
    activity: ImportedActivity,
  ): Promise<ImportResult> {
    const existing = await this.prisma.eventActivity.findFirst({
      where: {
        provider: ConnectorProvider.GARMIN,
        externalId: activity.externalId,
        event: { athleteId: account.athleteId },
      },
    });
    if (existing) {
      return { activity: existing, created: false };
    }

    const summary = activity.raw as GarminActivitySummary;
    const metrics = activityMetrics(summary);
    const saved = await this.prisma.$transaction(async (tx) => {
      const event = await tx.event.create({
        data: {
          athleteId: account.athleteId,
          name: activity.name || summary.activityType || 'Activity',
          type: EventType.ACTIVITY,
          startDate: new Date(activity.startDate),
          endDate: new Date(activity.endDate),
        },
      });
      return tx.eventActivity.create({
        data: {
          provider: ConnectorProvider.GARMIN,
          ...metrics,
          // The activity file brings the stream, in its own notification
          stream: compressActivityStream({}) as object,
          externalId: activity.externalId,
          event: { connect: { eventId: event.eventId } },
        },
      });
    });

    return { activity: saved, created: true };
  }

  /**
   * Activity files can be downloaded once, within 24 hours (a second
   * download answers 410). The file often arrives before its activity is
   * saved: the job is then retried until it is.
   */
  private async processActivityFile(
    notification: GarminNotificationJobData,
    account: ProviderAccount | null,
    lastAttempt: boolean,
  ): Promise<void> {
    const entry =
      notification.entry as unknown as Partial<GarminActivityFileNotification>;
    const { callbackURL } = notification;
    if (!callbackURL) return;

    const fileType = String(entry.fileType ?? '').toUpperCase();
    const parsable = fileType === 'FIT' || fileType === 'GPX';
    const activityId =
      entry.activityId === undefined ? null : String(entry.activityId);

    let activity: EventActivity | null = null;
    if (account?.importActivitiesEnabled && parsable && activityId) {
      activity = await this.prisma.eventActivity.findFirst({
        where: {
          provider: ConnectorProvider.GARMIN,
          externalId: activityId,
          event: { athleteId: account.athleteId },
        },
      });
      // Left out by the sport filter: it will never be saved, so its file
      // is pulled to answer the ping and dropped without waiting
      const filtered =
        !activity &&
        (await this.prisma.providerSkippedImport.findUnique({
          where: {
            providerAccountId_externalId: {
              providerAccountId: account.providerAccountId,
              externalId: activityId,
            },
          },
          select: { providerSkippedImportId: true },
        }));
      if (!activity && !filtered && !lastAttempt) {
        throw new GarminActivityNotSavedError(activityId);
      }
      if (!activity && !filtered) {
        // The file is still pulled to answer the ping, but its stream is lost
        this.logger.warn(
          `Garmin activity ${activityId} was still not saved after every attempt: its file is dropped`,
        );
      }
    }

    let file: ArrayBuffer;
    try {
      file = await this.pullCallback<ArrayBuffer>(
        callbackURL,
        account,
        'arraybuffer',
      );
    } catch (error) {
      const status = isAxiosError(error) ? error.response?.status : undefined;
      if (status === 410 || status === 404 || status === 412) {
        this.logger.warn(
          `Garmin activity file ${activityId ?? ''} answered ${status}: ${garminErrorMessage(error)}`,
        );
        return;
      }
      // Without an account there is no token to pull with: a retry can't help
      if (!account && (status === 400 || status === 401)) {
        this.logger.debug(
          `Garmin activity file ${activityId ?? ''} answered ${status} for a user without an account`,
        );
        return;
      }
      // The file is requested as binary: axios' message hides Garmin's reason
      if (status === 400 || status === 401) {
        this.logger.warn(
          `Garmin activity file ${activityId ?? ''} answered ${status}: ${garminErrorMessage(error)}`,
        );
      }
      throw error;
    }

    if (!activity || !account) return;

    const parsed = await this.activityFileParserService.parseByFileType(
      file,
      fileType as 'FIT' | 'GPX',
    );
    const details = buildFitActivityDetails(parsed);
    const fitRpe = extractGarminFitRpe(parsed.fit?.sessions);
    const fitNutrition = extractGarminFitNutrition(
      parsed.fit?.sessions,
      parsed.fit?.manufacturer,
    );
    const { eventActivityId } = activity;

    await this.prisma.$transaction(async (tx) => {
      await tx.eventActivity.update({
        where: { eventActivityId },
        // A corrected activity keeps its corrections over the new recording
        data: {
          ...(await streamUpdate(tx, eventActivityId, details.stream)),
          ...fitRecordingFields(parsed, activity.deviceName),
          ...(activity.rpe == null && fitRpe !== undefined
            ? { rpe: fitRpe }
            : {}),
          // Nutrition/hydration come from the Garmin FIT decode; the helper
          // returns only the fields present, so absent ones stay null.
          ...(fitNutrition ?? {}),
        },
      });
      if (details.segments.length > 0) {
        await tx.activitySegment.deleteMany({ where: { eventActivityId } });
        await tx.activitySegment.createMany({
          data: details.segments.map((segment) => ({
            ...segment,
            eventActivityId,
          })),
        });
      }
    });

    if (activity.eventId) {
      await this.queueService.addActivityProcessingJob(
        eventActivityId,
        activity.eventId,
      );
    }
    await this.files?.keep(eventActivityId, {
      bytes: file,
      format: fileType as 'FIT' | 'GPX',
      source: ConnectorProvider.GARMIN,
      parsed,
    });
  }

  // ---------------------------------------------------------------------------
  // Health
  // ---------------------------------------------------------------------------

  private async saveHealthSummaries(
    account: ProviderAccount,
    summaryType: string,
    summaries: Summary[],
  ): Promise<void> {
    if (!account.importMetricsEnabled || summaries.length === 0) return;

    let metrics: GarminMetricRecord[];
    switch (summaryType) {
      case 'dailies':
        metrics = mapGarminDailies(
          summaries as unknown as GarminDailySummary[],
        );
        await this.saveNightHeartRate(
          account.athleteId,
          summaries as unknown as GarminDailySummary[],
        );
        break;
      case 'sleeps':
        metrics = mapGarminSleeps(summaries as unknown as GarminSleepSummary[]);
        await this.saveNights(
          account.athleteId,
          summaries as unknown as GarminSleepSummary[],
        );
        break;
      case 'bodyComps':
        metrics = mapGarminBodyComps(
          summaries as unknown as GarminBodyCompositionSummary[],
        );
        break;
      case 'userMetrics':
        metrics = mapGarminUserMetrics(
          summaries as unknown as GarminUserMetricsSummary[],
        );
        break;
      case 'healthSnapshot':
        metrics = mapGarminHealthSnapshots(
          summaries as unknown as GarminHealthSnapshotSummary[],
        );
        break;
      case 'hrv':
        metrics = mapGarminHrv(summaries as unknown as GarminHrvSummary[]);
        await this.saveNightHrv(
          account.athleteId,
          summaries as unknown as GarminHrvSummary[],
        );
        break;
      case 'bloodPressures':
        metrics = mapGarminBloodPressures(
          summaries as unknown as GarminBloodPressureSummary[],
        );
        break;
      case 'skinTemp':
        metrics = mapGarminSkinTemps(
          summaries as unknown as GarminSkinTempSummary[],
        );
        break;
      case 'allDayRespiration':
        metrics = await this.mergeDailyPartials(
          account.athleteId,
          garminRespirationPartials(
            summaries as unknown as GarminRespirationSummary[],
          ),
        );
        break;
      case 'pulseox':
        metrics = await this.mergeDailyPartials(
          account.athleteId,
          garminPulseOxPartials(summaries as unknown as GarminPulseOxSummary[]),
        );
        break;
      default:
        this.logger.debug(`Garmin ${summaryType} summaries are not saved`);
        return;
    }

    await this.saveMetrics(account.athleteId, metrics);
  }

  /**
   * Keeps each summary of a day in Redis, replaced by its updates, and
   * averages the whole day: a ping only carries the summaries synced since
   * the previous one.
   */
  private async mergeDailyPartials(
    athleteId: number,
    partials: GarminDailyPartial[],
  ): Promise<GarminMetricRecord[]> {
    const days = new Map<string, { type: MetricType; day: string }>();
    const redis = this.getRedis();
    for (const partial of partials) {
      const key = `garmin:daily:${athleteId}:${partial.type}:${partial.day}`;
      await redis.hset(
        key,
        partial.key,
        JSON.stringify({
          sum: partial.sum,
          count: partial.count,
          min: partial.min,
        }),
      );
      await redis.expire(key, DAILY_PARTIALS_TTL_SECONDS);
      days.set(key, { type: partial.type, day: partial.day });
    }

    const metrics: GarminMetricRecord[] = [];
    for (const [key, { type, day }] of days) {
      const parts = Object.values(await redis.hgetall(key)).map(
        (value) =>
          JSON.parse(value) as { sum: number; count: number; min: number },
      );
      const metric = aggregateGarminPartials(type, day, parts);
      if (metric) metrics.push(metric);
    }
    return metrics;
  }

  /**
   * A night's heart rate comes with the dailies of the evening and of the
   * morning, its window with sleeps and its HRV with hrv, in any order and
   * resent as they get more complete. Each day's series waits in Redis,
   * merged by minute, and the night is rebuilt whenever a part arrives.
   */
  private async stashSeries(key: string, samples: TimedValue[]) {
    if (!samples.length) return;
    const redis = this.getRedis();
    await redis.hset(
      key,
      Object.fromEntries(samples.map(([time, value]) => [time, value])),
    );
    await redis.expire(key, DAILY_PARTIALS_TTL_SECONDS);
  }

  private async stashedSeries(keys: string[]): Promise<TimedValue[]> {
    const redis = this.getRedis();
    const series: TimedValue[] = [];
    for (const key of keys) {
      for (const [time, value] of Object.entries(await redis.hgetall(key))) {
        series.push([Number(time), Number(value)]);
      }
    }
    return series;
  }

  private async saveNightHeartRate(
    athleteId: number,
    summaries: GarminDailySummary[],
  ) {
    if (!this.sleepNights) return;
    for (const summary of summaries) {
      const daily = garminDailyHeartRate(summary);
      if (!daily) continue;
      await this.stashSeries(
        `garmin:hr:${athleteId}:${daily.day}`,
        daily.samples,
      );
      const times = daily.samples.map(([time]) => time);
      const nights = await this.sleepNights.overlapping(
        athleteId,
        ConnectorProvider.GARMIN,
        new Date(Math.min(...times) * 1000),
        new Date((Math.max(...times) + 60) * 1000),
      );
      for (const night of nights) {
        await this.rebuildNight(athleteId, {
          day: night.date.toISOString().slice(0, 10),
          startAt: night.startAt,
          endAt: night.endAt,
          utcOffsetMinutes: night.utcOffsetMinutes,
          stages: null,
        });
      }
    }
  }

  private async saveNights(athleteId: number, summaries: GarminSleepSummary[]) {
    if (!this.sleepNights) return;
    for (const summary of summaries) {
      const window = garminNightWindow(summary);
      if (window) await this.rebuildNight(athleteId, window, true);
    }
  }

  private async saveNightHrv(athleteId: number, summaries: GarminHrvSummary[]) {
    if (!this.sleepNights) return;
    for (const summary of summaries) {
      const hrv = garminNightHrv(summary);
      if (!hrv) continue;
      await this.stashSeries(`garmin:hrv:${athleteId}:${hrv.day}`, hrv.samples);
      const night = await this.sleepNights.find(
        athleteId,
        hrv.day,
        ConnectorProvider.GARMIN,
      );
      if (night) {
        await this.rebuildNight(athleteId, {
          day: hrv.day,
          startAt: night.startAt,
          endAt: night.endAt,
          utcOffsetMinutes: night.utcOffsetMinutes,
          stages: null,
        });
      }
    }
  }

  /**
   * shortcut: a daily and a sleep handled at the same instant by two jobs can
   * miss each other; the next resend of either (Garmin resends the day's
   * daily on every sync) fills the night in.
   */
  private async rebuildNight(
    athleteId: number,
    window: {
      day: string;
      startAt: Date;
      endAt: Date;
      utcOffsetMinutes: number;
      stages: TimedStage[] | null;
    },
    fromSleep = false,
  ) {
    const sleepNights = this.sleepNights;
    if (!sleepNights) return;
    const stored = await sleepNights.find(
      athleteId,
      window.day,
      ConnectorProvider.GARMIN,
    );
    const offset = window.utcOffsetMinutes * 60;
    // A night crosses midnight: the evening's daily and the morning's
    const days = new Set(
      [window.startAt, window.endAt]
        .map((date) => garminLocalDay(date.getTime() / 1000, offset))
        .filter((day): day is string => day !== null),
    );
    const merge = (kept: TimedValue[], fresh: TimedValue[]) => [
      ...new Map([...kept, ...fresh].map(([t, v]) => [t, v] as const)),
    ];
    const heartRate = merge(
      stored ? absoluteSeries(stored.startAt, stored.heartRate) : [],
      await this.stashedSeries(
        [...days].map((d) => `garmin:hr:${athleteId}:${d}`),
      ),
    );
    const hrv = merge(
      stored ? absoluteSeries(stored.startAt, stored.hrv) : [],
      await this.stashedSeries([`garmin:hrv:${athleteId}:${window.day}`]),
    );
    const start = (date: Date) => Math.floor(date.getTime() / 1000);
    const stages: TimedStage[] | null = fromSleep
      ? window.stages
      : stored && Array.isArray(stored.stages)
        ? (stored.stages as TimedStage[]).map(([from, to, stage]) => [
            start(stored.startAt) + from,
            start(stored.startAt) + to,
            stage,
          ])
        : null;
    if (!fromSleep && !stored) return;
    await sleepNights.save(athleteId, ConnectorProvider.GARMIN, {
      ...window,
      heartRate,
      hrv,
      stages,
    });
  }

  private async saveMetrics(
    athleteId: number,
    metrics: GarminMetricRecord[],
  ): Promise<void> {
    const valid = metrics.filter(
      (metric) =>
        !Number.isNaN(metric.date.getTime()) && Number.isFinite(metric.value),
    );
    if (valid.length === 0) return;

    const completed = await savingCompletesHeartRateProfile(
      this.prisma,
      athleteId,
      valid.map((metric) => metric.type),
      () =>
        this.prisma.$transaction(
          valid.map((metric) =>
            this.prisma.athleteMetric.upsert({
              where: {
                athleteId_type_date: {
                  athleteId,
                  type: metric.type,
                  date: metric.date,
                },
              },
              create: {
                athleteId,
                type: metric.type,
                date: metric.date,
                value: roundMetricValue(metric.value),
                source: ConnectorProvider.GARMIN,
              },
              update: {
                value: roundMetricValue(metric.value),
                source: ConnectorProvider.GARMIN,
              },
            }),
          ),
        ),
    );
    if (completed) await this.queueService.addTrainingLoadRecalcJob(athleteId);
  }
}
