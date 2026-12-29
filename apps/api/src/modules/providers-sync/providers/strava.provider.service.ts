import axios, { isAxiosError } from 'axios';
import { setTimeout as sleep } from 'node:timers/promises';

import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  ConnectorProvider,
  EventActivity,
  EventType,
  ProviderAccount,
  SportType,
} from '@openathlete/database';
import { ActivityStream, ApiEnvSchemaType } from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { createStream } from 'src/modules/core/helpers/stored-stream';

import { compressActivityStream } from '../../core/helpers/activity-stream';
import {
  roundCadence,
  roundDistance,
  roundElevation,
  roundEnergy,
  roundHeartrate,
  roundPower,
  roundSpeed,
} from '../../core/helpers/round-activity-values';
import {
  stravaActivitySport,
  stravaLaps,
  stravaRpe,
} from '../../core/helpers/strava';
import { StravaSteam, StravaSummaryActivity } from '../../core/types/connector';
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
  ImportOptions,
  ImportResult,
  ImportedActivity,
  ProviderImportCapability,
} from '../base/provider-import.interface';
import { providerRedirectUri } from '../base/provider-urls';
import { ProviderRateLimitError } from '../errors/provider-rate-limit.error';

/** Lets the app edit activities: needed to write their description */
export const STRAVA_WRITE_SCOPE = 'activity:write';

/** Strava lists the scopes the user accepted, comma or space separated */
export function hasStravaWriteScope(scopes: string | null | undefined) {
  return (scopes ?? '').split(/[\s,]+/).includes(STRAVA_WRITE_SCOPE);
}

// Strava's quotas reset every 15 minutes
const STRAVA_RATE_LIMIT_RETRY_MS = 15 * 60 * 1000;
const STREAM_RETRY_DELAYS_MS = [2_000, 10_000];
const EXPIRY_MARGIN_MS = 5 * 60 * 1000;
const SUBSCRIPTION_RECHECK_MS = 60 * 1000;

function tokenExpiry(token: OAuthTokenResponse): Date | null {
  return token.expires_in
    ? new Date(Date.now() + token.expires_in * 1000)
    : null;
}

@Injectable()
export class StravaProviderService
  extends BaseProviderService
  implements ProviderImportCapability
{
  protected readonly provider = ConnectorProvider.STRAVA;
  private static readonly stravaActivityIdAllowlist = /^\d{1,20}$/;

  private tryNormalizeStravaActivityId(activityId: unknown): string | null {
    const idStr =
      typeof activityId === 'string'
        ? activityId.trim()
        : String(activityId).trim();

    if (!StravaProviderService.stravaActivityIdAllowlist.test(idStr)) {
      return null;
    }

    if (idStr === '0') {
      return null;
    }

    return idStr;
  }

  private getStravaActivityUrl(activityId: string): string {
    return new URL(
      `/api/v3/activities/${encodeURIComponent(activityId)}`,
      'https://www.strava.com',
    ).toString();
  }

  protected get oauthConfig(): OAuthConfig {
    return {
      authorizationUrl: 'https://www.strava.com/oauth/authorize',
      tokenUrl: 'https://www.strava.com/api/v3/oauth/token',
      clientId: this.configService.get('STRAVA_CLIENT_ID') || '',
      clientSecret: this.configService.get('STRAVA_CLIENT_SECRET') || '',
      redirectUri: providerRedirectUri(
        this.configService.get('STRAVA_REDIRECT_URI'),
        this.configService.get('APP_URL'),
        'strava',
      ),
      // The user can untick activity:write on Strava's consent page: the
      // import works without it, only the activity description needs it
      scopes: ['read', 'activity:read_all', STRAVA_WRITE_SCOPE],
    };
  }

  constructor(
    prisma: PrismaService,
    configService: ConfigService<ApiEnvSchemaType, true>,
    @Inject(forwardRef(() => QueueService))
    private readonly queueService: QueueService,
  ) {
    super(prisma, configService);
  }

  /**
   * Strava-specific: Override refresh to use different endpoint
   */
  override async refreshAccessToken(
    refreshToken: string,
  ): Promise<OAuthTokenResponse> {
    try {
      const { data } = await axios.post<OAuthTokenResponse>(
        'https://www.strava.com/api/v3/oauth/token',
        {
          client_id: this.oauthConfig.clientId,
          client_secret: this.oauthConfig.clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        },
        {
          headers: {
            'Content-Type': 'application/json',
          },
        },
      );

      return data;
    } catch (error) {
      if (isAxiosError(error)) {
        this.logger.error(
          `Strava token refresh failed: ${JSON.stringify(error.response?.data)}`,
        );
      }
      throw error;
    }
  }

  /**
   * Strava-specific: an account without an expiry (connected before it was
   * stored) keeps its token until Strava refuses it with a 401
   */
  override async getValidAccessToken(
    account: ProviderAccount,
  ): Promise<string> {
    // Access tokens last six hours: refresh shortly before, rather than
    // spending a refused request on each first call after the expiry
    if (
      account.accessToken &&
      (!account.expiresAt ||
        account.expiresAt.getTime() - EXPIRY_MARGIN_MS > Date.now())
    ) {
      return account.accessToken;
    }

    // Otherwise refresh (will generate new access token)
    if (!account.refreshToken) {
      throw new Error('No refresh token available for Strava');
    }

    this.logger.debug(
      `Refreshing Strava access token for athlete ${account.athleteId}`,
    );

    const tokenResponse = await this.refreshAccessToken(account.refreshToken);

    const updated = await this.prisma.providerAccount.update({
      where: {
        providerAccountId: account.providerAccountId,
      },
      data: {
        accessToken: tokenResponse.access_token,
        refreshToken: tokenResponse.refresh_token ?? account.refreshToken,
        expiresAt: tokenExpiry(tokenResponse),
      },
    });
    account.accessToken = updated.accessToken;
    account.refreshToken = updated.refreshToken;
    account.expiresAt = updated.expiresAt;

    return tokenResponse.access_token;
  }

  /**
   * Make an authenticated request to Strava API with automatic token refresh on 401
   * @param account Provider account
   * @param requestFn Function that makes the API request with the access token
   * @returns The response data
   */
  private async makeAuthenticatedRequest<T>(
    account: ProviderAccount,
    requestFn: (accessToken: string) => Promise<T>,
  ): Promise<T> {
    let accessToken = await this.getValidAccessToken(account);

    try {
      return await requestFn(accessToken);
    } catch (error) {
      // Check if it's a 401 Unauthorized error
      if (
        isAxiosError(error) &&
        error.response?.status === 401 &&
        account.refreshToken
      ) {
        this.logger.warn(
          `Access token invalid for Strava account ${account.providerAccountId}, refreshing...`,
        );

        // Refresh the token
        const tokenResponse = await this.refreshAccessToken(
          account.refreshToken,
        );

        // Update the account in database
        const updatedAccount = await this.prisma.providerAccount.update({
          where: {
            providerAccountId: account.providerAccountId,
          },
          data: {
            accessToken: tokenResponse.access_token,
            refreshToken: tokenResponse.refresh_token ?? account.refreshToken,
            expiresAt: tokenExpiry(tokenResponse),
          },
        });

        // Update the account object for potential retry and subsequent calls
        account.accessToken = updatedAccount.accessToken;
        account.refreshToken = updatedAccount.refreshToken;
        account.expiresAt = updatedAccount.expiresAt;

        // Retry the request with the new token
        accessToken = tokenResponse.access_token;
        return await requestFn(accessToken);
      }

      // Re-throw if it's not a 401 or if we can't refresh
      throw error;
    }
  }

  /**
   * Complete OAuth flow and save account
   */
  async connect(
    user: AuthUser,
    code: string,
    /** The scope query parameter of the OAuth redirect */
    grantedScope?: string,
  ): Promise<ProviderAccount> {
    const tokenResponse = await this.exchangeCodeForTokens(code);

    // Get athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { userId: user.userId },
      include: { user: true },
    });

    if (!athlete) {
      throw new Error('Athlete not found');
    }

    // Extract external user ID from Strava response
    // Strava includes athlete data in the token response
    const tokenData = tokenResponse;
    const externalUserId = tokenData.athlete?.id?.toString();

    const connectedBefore = await this.prisma.providerAccount.findFirst({
      where: { athleteId: athlete.athleteId, provider: this.provider },
      select: { providerAccountId: true },
    });

    // Save provider account
    const account = await this.saveProviderAccount({
      athleteId: athlete.athleteId,
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token ?? '',
      // Strava returns the accepted scopes on the redirect, not with the token
      scopes: tokenResponse.scope ?? grantedScope,
      externalUserId,
    });

    // On by default for new connections only: athletes who connected before
    // the feature existed turn it on themselves from Settings
    if (!connectedBefore && hasStravaWriteScope(account.scopes)) {
      return this.prisma.providerAccount.update({
        where: { providerAccountId: account.providerAccountId },
        data: { activityDescriptionEnabled: true },
      });
    }

    return account;
  }

  private rethrowRateLimit(error: unknown): never {
    if (isAxiosError(error) && error.response?.status === 429) {
      throw new ProviderRateLimitError('Strava', STRAVA_RATE_LIMIT_RETRY_MS);
    }
    throw error;
  }

  /** The activity's current description, read just before it is rewritten */
  async getActivityDescription(
    account: ProviderAccount,
    activityId: string,
  ): Promise<string> {
    const id = this.tryNormalizeStravaActivityId(activityId);
    if (!id) throw new Error(`Invalid Strava activity id ${activityId}`);
    try {
      const activity = await this.makeAuthenticatedRequest(
        account,
        async (accessToken) => {
          const response = await axios.get<{ description?: string | null }>(
            this.getStravaActivityUrl(id),
            {
              headers: { Authorization: `Bearer ${accessToken}` },
              timeout: 15000,
            },
          );
          return response.data;
        },
      );
      return activity.description ?? '';
    } catch (error) {
      this.rethrowRateLimit(error);
    }
  }

  async updateActivityDescription(
    account: ProviderAccount,
    activityId: string,
    description: string,
  ): Promise<void> {
    const id = this.tryNormalizeStravaActivityId(activityId);
    if (!id) throw new Error(`Invalid Strava activity id ${activityId}`);
    try {
      await this.makeAuthenticatedRequest(account, async (accessToken) => {
        await axios.put(
          this.getStravaActivityUrl(id),
          { description },
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            timeout: 15000,
          },
        );
      });
    } catch (error) {
      this.rethrowRateLimit(error);
    }
  }

  /**
   * Sends a recorded FIT file to the athlete's Strava as a virtual ride.
   * Strava reads it in the background and tells us by webhook, like any
   * new activity. `externalId` names the file: Strava refuses the same
   * one twice, which is reported as `duplicate`, never as a failure.
   */
  async uploadVirtualRide(
    account: ProviderAccount,
    file: { bytes: Buffer; name: string; externalId: string },
  ): Promise<'sent' | 'duplicate'> {
    const form = new FormData();
    form.append(
      'file',
      new Blob([new Uint8Array(file.bytes)]),
      `${file.externalId}.fit`,
    );
    form.append('data_type', 'fit');
    form.append('name', file.name);
    form.append('sport_type', 'VirtualRide');
    form.append('trainer', '1');
    form.append('external_id', `${file.externalId}.fit`);
    try {
      await this.makeAuthenticatedRequest(account, async (accessToken) => {
        await axios.post('https://www.strava.com/api/v3/uploads', form, {
          headers: { Authorization: `Bearer ${accessToken}` },
          timeout: 30000,
        });
      });
      return 'sent';
    } catch (error) {
      // 400 with "duplicate of activity 123": Strava has this ride already
      if (
        isAxiosError(error) &&
        error.response?.status === 400 &&
        /duplicate/i.test(JSON.stringify(error.response.data ?? ''))
      ) {
        return 'duplicate';
      }
      this.rethrowRateLimit(error);
    }
  }

  /**
   * Import activities from Strava
   */
  async importActivities(
    account: ProviderAccount,
    options?: ImportOptions,
  ): Promise<ImportedActivity[]> {
    let page = 1;
    const limit = options?.limit ?? Number.POSITIVE_INFINITY;
    const activities: ImportedActivity[] = [];

    while (activities.length < limit) {
      const data = await this.makeAuthenticatedRequest<StravaSummaryActivity[]>(
        account,
        async (accessToken) => {
          const response = await axios.get<StravaSummaryActivity[]>(
            // 200 is the largest page Strava allows: 7x fewer rate-limited calls
            // `after` lets Strava stop at the start date instead of paging
            // through the whole history
            `https://www.strava.com/api/v3/athlete/activities?page=${page}&per_page=200${
              options?.startDate
                ? `&after=${Math.floor(options.startDate.getTime() / 1000)}`
                : ''
            }`,
            {
              headers: {
                Authorization: `Bearer ${accessToken}`,
              },
              // Pages of 200 activities regularly took more than 15s
              timeout: 30000,
            },
          );
          return response.data;
        },
      );

      if (data.length === 0) break;

      for (const activity of data) {
        if (activities.length >= limit) break;

        const startDate = new Date(activity.start_date);
        const endDate = new Date(startDate);
        endDate.setSeconds(endDate.getSeconds() + activity.elapsed_time);

        // Apply date filters if provided
        if (options?.startDate && startDate < options.startDate) continue;
        if (options?.endDate && startDate > options.endDate) continue;

        activities.push({
          externalId: activity.id.toString(),
          name: activity.name,
          startDate,
          endDate,
          sport: stravaActivitySport(activity),
          distance: activity.distance,
          duration: activity.elapsed_time,
          raw: activity,
        });
      }

      page++;
    }

    return activities;
  }

  /**
   * Import and save a single activity
   */
  async importActivity(
    account: ProviderAccount,
    activity: ImportedActivity,
  ): Promise<ImportResult> {
    const existing = await this.prisma.eventActivity.findFirst({
      where: {
        externalId: activity.externalId,
      },
    });

    if (existing) {
      return { activity: existing, created: false };
    }

    // Get athlete (only need athleteId, no need for user relation)
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: account.athleteId },
      select: { athleteId: true },
    });

    if (!athlete) {
      throw new Error('Athlete not found');
    }

    // Read first: a refusal that delays the job must not leave an empty event
    const stravaActivity = activity.raw as StravaSummaryActivity;
    const streams = await this.fetchStreams(account, stravaActivity);

    // Create event
    const event = await this.prisma.event.create({
      data: {
        athleteId: athlete.athleteId,
        name: activity.name,
        type: EventType.ACTIVITY,
        startDate: activity.startDate,
        endDate: activity.endDate,
      },
    });

    const savedActivity = await this.saveActivity(
      event,
      stravaActivity,
      streams,
    );

    return { activity: savedActivity, created: true };
  }

  /**
   * The recording is read only once, when the activity is saved: a server
   * error is tried again before giving up on it, a quota waits its turn.
   */
  private async fetchStreams(
    account: ProviderAccount,
    activity: StravaSummaryActivity,
  ): Promise<StravaSteam[]> {
    // A manual entry has no recording: nothing is wrong
    if (activity.manual) return [];

    try {
      return await this.makeAuthenticatedRequest(account, (accessToken) =>
        this.requestStreams(activity.id, accessToken),
      );
    } catch (error) {
      return this.rethrowRateLimit(error);
    }
  }

  private async requestStreams(
    activityId: number,
    accessToken: string,
  ): Promise<StravaSteam[]> {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await axios.get<StravaSteam[]>(
          `https://www.strava.com/api/v3/activities/${activityId}/streams`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            params: {
              keys: 'time,distance,latlng,altitude,heartrate,cadence,watts,temp',
            },
            timeout: 45000, // 45 seconds: large activities are slow to come
          },
        );
        return response.data;
      } catch (error) {
        const status = isAxiosError(error) ? error.response?.status : undefined;
        // The token is refreshed, or the job delayed, by the callers
        if (status === 401 || status === 429) throw error;
        // Strava's answer for an activity without a recording
        if (status === 404) return [];
        const passing = !status || status >= 500;
        if (passing && attempt < STREAM_RETRY_DELAYS_MS.length) {
          await sleep(STREAM_RETRY_DELAYS_MS[attempt]);
          continue;
        }
        this.logger.error(
          `Strava activity ${activityId} saved without its recording: ${error instanceof Error ? error.message : String(error)}`,
        );
        return [];
      }
    }
  }

  private async saveActivity(
    event: { eventId: number },
    activity: StravaSummaryActivity,
    streams: StravaSteam[],
  ): Promise<EventActivity> {
    const mergedData: ActivityStream = {};
    for (const stream of streams) {
      const key = stream.type as keyof ActivityStream;
      if (key === 'latlng') {
        mergedData[key] = stream.data as number[][];
      } else {
        mergedData[key] = stream.data as number[];
      }
    }

    const compressionStart = Date.now();
    const compressedActivityStream = compressActivityStream(mergedData);
    const compressionTime = Date.now() - compressionStart;
    if (compressionTime > 1000) {
      this.logger.debug(
        `Stream compression took ${compressionTime}ms for activity ${activity.id}`,
      );
    }

    const sport = stravaActivitySport(activity);

    const savedActivity = await this.prisma.eventActivity.create({
      data: {
        provider: ConnectorProvider.STRAVA,
        distance: roundDistance(activity.distance),
        elevationGain: roundElevation(activity.total_elevation_gain),
        movingTime: activity.moving_time,
        averageSpeed: roundSpeed(activity.average_speed) ?? 0,
        maxSpeed: roundSpeed(activity.max_speed) ?? 0,
        averageCadence: roundCadence(activity.average_cadence),
        averageWatts: roundPower(activity.average_watts),
        maxWatts: roundPower(activity.max_watts),
        weightedAverageWatts: roundPower(activity.weighted_average_watts),
        averageHeartrate: roundHeartrate(activity.average_heartrate),
        maxHeartrate: roundHeartrate(activity.max_heartrate),
        kilojoules: roundEnergy(activity.kilojoules),
        rpe: stravaRpe(activity.perceived_exertion),
        sport,
        ...(await createStream(compressedActivityStream)),
        externalId: activity.id.toString(),
        event: {
          connect: {
            eventId: event.eventId,
          },
        },
        segments: { create: stravaLaps(activity, mergedData) },
      },
    });

    return savedActivity;
  }

  /**
   * Import initial activities from Strava when connecting
   * Fetches activities and adds them to the import queue
   */
  async queueFullImport(
    account: ProviderAccount,
    { since }: FullImportOptions = {},
  ): Promise<FullImportResult> {
    this.logger.log(
      `Queueing Strava historical import for account ${account.providerAccountId}${since ? ` since ${since.toISOString()}` : ''}`,
    );
    // Only said when true: a whole-history result stays as it was
    const partial = since ? { partial: true } : {};

    try {
      const activities = await this.importActivities(
        account,
        since ? { startDate: since } : undefined,
      );

      this.logger.log(
        `Fetched ${activities.length} activities from Strava for account ${account.providerAccountId}`,
      );

      if (activities.length === 0) {
        this.logger.log('No new activities to import');
        return { queuedActivities: 0, ...partial };
      }

      const queued = await this.enqueueActivities(account, activities);

      this.logger.log(
        `Successfully queued ${queued} activities for import (out of ${activities.length} total)`,
      );

      return { queuedActivities: queued, ...partial };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      const errorName = error instanceof Error ? error.name : 'UnknownError';

      this.logger.error(
        `Error in queueFullImport for account ${account.providerAccountId}: ${errorName}: ${errorMessage}`,
        error instanceof Error ? error.stack : undefined,
      );

      // Re-throw to be caught by the caller
      throw error;
    }
  }

  /**
   * Activities imported before the sport was read from `sport_type` were
   * filed under the parent sport (a trail run as a run). An import that
   * fetches them again puts them right, from the summaries it already has.
   */
  private async correctSports(
    existing: {
      eventActivityId: number;
      externalId: string;
      sport: SportType;
      provider: ConnectorProvider | null;
    }[],
    activities: ImportedActivity[],
  ) {
    const fetched = new Map(
      activities.map((a) => [a.externalId, a.sport as SportType]),
    );
    const bySport = new Map<SportType, number[]>();
    for (const activity of existing) {
      const sport = fetched.get(activity.externalId);
      if (
        activity.provider !== ConnectorProvider.STRAVA ||
        !sport ||
        sport === SportType.OTHER ||
        sport === activity.sport
      ) {
        continue;
      }
      bySport.set(sport, [
        ...(bySport.get(sport) ?? []),
        activity.eventActivityId,
      ]);
    }
    for (const [sport, ids] of bySport) {
      await this.prisma.eventActivity.updateMany({
        where: { eventActivityId: { in: ids } },
        data: { sport },
      });
      this.logger.log(`Filed ${ids.length} Strava activities under ${sport}`);
    }
  }

  private async enqueueActivities(
    account: ProviderAccount,
    activities: ImportedActivity[],
  ): Promise<number> {
    if (activities.length === 0) {
      return 0;
    }

    const existing = await this.prisma.eventActivity.findMany({
      where: {
        externalId: {
          in: activities.map((a) => a.externalId),
        },
      },
      select: {
        eventActivityId: true,
        externalId: true,
        sport: true,
        provider: true,
      },
    });

    const existingIdsSet = new Set(existing.map((a) => a.externalId));
    await this.correctSports(existing, activities);

    const newActivities = activities.filter(
      (a) => !existingIdsSet.has(a.externalId),
    );

    if (newActivities.length === 0) {
      this.logger.log('All activities already imported');
      return 0;
    }

    await this.queueService.addActivityImportJobs(account, newActivities, true);
    return newActivities.length;
  }

  /**
   * Give the connection back to Strava, which counts an athlete against the
   * limit of our app until it is told. Its failures never block: an access
   * already taken back there answers an error too.
   */
  async disconnect(account: ProviderAccount): Promise<void> {
    try {
      // Strava ends the access of the whole app, another account included
      const shared = await this.prisma.providerAccount.findFirst({
        where: {
          provider: ConnectorProvider.STRAVA,
          externalUserId: account.externalUserId,
          status: 'active',
          NOT: { providerAccountId: account.providerAccountId },
        },
        select: { providerAccountId: true },
      });
      if (shared) return;
      const accessToken = await this.getValidAccessToken(account);
      await axios.post(
        'https://www.strava.com/oauth/deauthorize',
        new URLSearchParams({ access_token: accessToken }),
        { timeout: 15_000 },
      );
      await this.prisma.providerAccount.update({
        where: { providerAccountId: account.providerAccountId },
        data: { accessToken: '', refreshToken: null, expiresAt: null },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to deauthorize Strava account ${account.providerAccountId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private subscriptionId?: Promise<number | null>;
  private subscriptionReadAt = 0;

  /**
   * Strava signs nothing: a notification is known by the id of our app's
   * subscription, read from Strava once and again when another id comes in.
   * While Strava cannot say, the notification goes through, as nothing in it
   * is used before the activity is read from Strava.
   */
  private async isOurSubscription(received: unknown): Promise<boolean> {
    const known = await this.subscriptionId?.catch(() => undefined);
    if (known != null && known === Number(received)) return true;
    if (Date.now() - this.subscriptionReadAt > SUBSCRIPTION_RECHECK_MS) {
      this.subscriptionReadAt = Date.now();
      this.subscriptionId = axios
        .get<{ id: number }[]>(
          'https://www.strava.com/api/v3/push_subscriptions',
          {
            params: {
              client_id: this.oauthConfig.clientId,
              client_secret: this.oauthConfig.clientSecret,
            },
            timeout: 10_000,
          },
        )
        .then(({ data }) => data[0]?.id ?? null);
    }
    try {
      return (await this.subscriptionId) === Number(received);
    } catch {
      this.logger.warn('Strava did not give the webhook subscription');
      return true;
    }
  }

  /**
   * Handle Strava webhook
   */
  async handleWebhook(payload: {
    object_id: number;
    owner_id: number;
    // Writing a description sends an update back: only creations import,
    // updates only fill an effort rated after the upload
    aspect_type: 'create' | 'update' | 'delete';
    subscription_id?: number;
  }): Promise<void> {
    this.logger.log(
      `Handling Strava webhook: objectId=${payload.object_id}, ownerId=${payload.owner_id}, aspectType=${payload.aspect_type}`,
    );
    if (
      (payload.aspect_type === 'create' || payload.aspect_type === 'update') &&
      payload.object_id &&
      payload.owner_id
    ) {
      const activityId = this.tryNormalizeStravaActivityId(payload.object_id);
      if (!activityId) {
        // Webhook payload is untrusted; reject unexpected IDs to prevent request forgery / SSRF.
        // Don't throw: webhook handlers should be resilient and return 200.
        this.logger.warn(
          `Invalid Strava webhook object_id: ${String(payload.object_id)}`,
        );
        return;
      }

      if (!(await this.isOurSubscription(payload.subscription_id))) {
        this.logger.warn('Strava webhook of another subscription, ignored');
        return;
      }

      // Find account by external_user_id (Strava athlete ID)
      const account = await this.prisma.providerAccount.findFirst({
        where: {
          provider: ConnectorProvider.STRAVA,
          externalUserId: payload.owner_id.toString(),
          status: 'active',
        },
        include: {
          athlete: {
            include: {
              user: true,
            },
          },
        },
      });

      if (!account || !account.athlete || !account.athlete.user) {
        this.logger.warn(
          `No active Strava account found for owner_id ${payload.owner_id}`,
        );
        return;
      }

      if (!account.importActivitiesEnabled) {
        this.logger.debug(
          `Import disabled for Strava account ${account.providerAccountId}, skipping webhook activity ${payload.object_id}`,
        );
        return;
      }

      // Check if activity already imported
      const existingActivity = await this.prisma.eventActivity.findFirst({
        where: {
          externalId: activityId,
        },
      });

      if (payload.aspect_type === 'update') {
        if (
          existingActivity?.provider === ConnectorProvider.STRAVA &&
          existingActivity.rpe == null
        ) {
          await this.importRpe(account, existingActivity, activityId);
        }
        return;
      }

      if (existingActivity) {
        this.logger.debug(
          `Activity ${payload.object_id} already imported, skipping`,
        );
        return;
      }

      const activity = await this.fetchActivityDetails(account, activityId);
      if (!activity) return;
      // A public activity of someone else can be read with any token
      if (activity.athlete?.id !== payload.owner_id) {
        this.logger.warn(
          `Strava activity ${activityId} is not one of athlete ${payload.owner_id}, ignored`,
        );
        return;
      }

      const endDate = new Date(activity.start_date);
      endDate.setSeconds(endDate.getSeconds() + activity.elapsed_time);

      const importedActivity: ImportedActivity = {
        externalId: activity.id.toString(),
        name: activity.name,
        startDate: new Date(activity.start_date),
        endDate,
        sport: stravaActivitySport(activity),
        distance: activity.distance,
        duration: activity.elapsed_time,
        raw: activity,
      };

      await this.queueService.addActivityImportJob(
        account,
        importedActivity,
        false,
      );

      this.logger.log(`Queued activity ${activityId} from webhook for import`);
    }
  }

  /** The detailed activity, or null once deleted or made private. */
  private async fetchActivityDetails(
    account: ProviderAccount,
    activityId: string,
  ): Promise<StravaSummaryActivity | null> {
    try {
      return await this.makeAuthenticatedRequest<StravaSummaryActivity>(
        account,
        async (accessToken) => {
          const response = await axios.get<StravaSummaryActivity>(
            this.getStravaActivityUrl(activityId),
            {
              headers: {
                Authorization: `Bearer ${accessToken}`,
              },
              timeout: 15000, // 15 seconds timeout for activity details
            },
          );
          return response.data;
        },
      );
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 404) {
        this.logger.warn(`Strava activity ${activityId} is gone, skipping`);
        return null;
      }
      throw error;
    }
  }

  /**
   * Athletes often rate their effort on Strava after the watch uploaded the
   * activity: take it while ours has none, never over the athlete's own.
   */
  private async importRpe(
    account: ProviderAccount,
    existing: EventActivity,
    activityId: string,
  ): Promise<void> {
    const activity = await this.fetchActivityDetails(account, activityId);
    const rpe = stravaRpe(activity?.perceived_exertion);
    if (rpe == null) return;

    const { count } = await this.prisma.eventActivity.updateMany({
      where: { eventActivityId: existing.eventActivityId, rpe: null },
      data: { rpe },
    });
    if (count > 0 && existing.eventId) {
      await this.queueService.addActivityProcessingJob(
        existing.eventActivityId,
        existing.eventId,
      );
    }
  }
}
