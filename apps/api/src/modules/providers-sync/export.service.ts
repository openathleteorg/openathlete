import { AxiosError } from 'axios';
import { createHash } from 'node:crypto';

import { Injectable, Logger, Optional } from '@nestjs/common';

import type { NormalizedWorkout } from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';

import { AnalyticsService } from '../analytics/analytics.service';
import { lostZoneTargetsNotification } from '../notification/push/workout-export';
import { PushNotificationService } from '../notification/services/push-notification.service';
import { PrismaService } from '../prisma/services/prisma.service';
import { CorosAdapter, GarminAdapter, SuuntoAdapter } from './adapters';
import { hasZoneTargets, resolveExportZones } from './export-zones';
import { mapToCoros, mapToGarmin, mapToSuunto } from './mapping';
import type { ProviderAdapter } from './provider-adapter.interface';

type ProviderKey = 'garmin' | 'suunto' | 'coros';

/**
 * Bumped when what a provider receives for the same workout changes: an
 * unchanged workout is skipped by its hash, so it would otherwise keep the
 * old format until edited. Suunto 2: guides offered in every mode of their
 * sport's group.
 */
const EXPORT_FORMAT_VERSION: Record<ProviderKey, number> = {
  garmin: 1,
  suunto: 2,
  coros: 1,
};
type ProviderEnum = 'GARMIN' | 'SUUNTO' | 'COROS';

const PROVIDER_NAMES: Record<ProviderKey, string> = {
  garmin: 'Garmin',
  suunto: 'Suunto',
  coros: 'COROS',
};

function providerKeyToEnum(provider: ProviderKey): ProviderEnum {
  switch (provider) {
    case 'garmin':
      return 'GARMIN';
    case 'suunto':
      return 'SUUNTO';
    case 'coros':
      return 'COROS';
  }
}

@Injectable()
export class ProviderExportService {
  private readonly logger = new Logger(ProviderExportService.name);

  private readonly adapters: Record<ProviderKey, ProviderAdapter>;

  constructor(
    private readonly prisma: PrismaService,
    garminAdapter: GarminAdapter,
    suuntoAdapter: SuuntoAdapter,
    corosAdapter: CorosAdapter,
    @Optional() private readonly analytics?: AnalyticsService,
    @Optional() private readonly push?: PushNotificationService,
  ) {
    this.adapters = {
      garmin: garminAdapter,
      suunto: suuntoAdapter,
      coros: corosAdapter,
    } as const;
  }

  private computeHash(
    provider: ProviderKey,
    date: string,
    normalized: NormalizedWorkout,
  ): string {
    // Version 1 stays out of the hash, so a provider whose format never
    // changed keeps the hashes of its past exports and nothing is resent
    // (COROS can't delete a workout, so a resend would leave a copy)
    const format = EXPORT_FORMAT_VERSION[provider];
    const json = JSON.stringify(
      format > 1 ? { date, normalized, format } : { date, normalized },
    );
    return createHash('sha256').update(json).digest('hex');
  }

  private mapPayload(
    provider: ProviderKey,
    date: string,
    normalized: NormalizedWorkout,
  ) {
    switch (provider) {
      case 'garmin':
        return mapToGarmin(date, normalized);
      case 'suunto':
        return mapToSuunto(date, normalized);
      case 'coros':
        return mapToCoros(date, normalized);
    }
  }

  async upsertPlannedExport(params: {
    athleteId: number;
    provider: ProviderKey;
    workoutId: number;
    date: string; // YYYY-MM-DD (UTC)
    normalized: NormalizedWorkout;
    previousExternalId?: string;
  }): Promise<{ skipped: boolean; externalId?: string }> {
    const { athleteId, provider, workoutId, date } = params;
    // A demo athlete's sessions stay in the app, whatever account it holds
    const demo = await this.prisma.athlete.count({
      where: { athleteId, user: { demoOwnerId: { not: null } } },
    });
    if (demo > 0) return { skipped: true };
    const providerEnum = providerKeyToEnum(provider);
    const plannedDate = new Date(`${date}T00:00:00.000Z`);
    const adapter = this.adapters[provider];
    const { workout: normalized, lostSteps } = await this.resolveZones(
      athleteId,
      params.normalized,
    );

    const contentHash = this.computeHash(provider, date, normalized);
    const payload = this.mapPayload(provider, date, normalized);

    const staleExports = await this.prisma.providerWorkoutExport.findMany({
      where: {
        athleteId: athleteId,
        provider: providerEnum,
        workoutId: workoutId,
        NOT: { plannedDate: plannedDate },
      },
    });

    // The session moved to another day: remove it from the old one
    for (const stale of staleExports) {
      if (adapter.deletePlannedWorkout) {
        try {
          await adapter.deletePlannedWorkout({
            athleteId,
            externalId: stale.externalId,
            scheduleId: stale.scheduleId,
            date: stale.plannedDate.toISOString().split('T')[0],
          });
        } catch (err) {
          this.logger.warn(
            `Failed to delete stale planned workout for provider ${provider} workout ${workoutId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      await this.prisma.providerWorkoutExport.deleteMany({
        where: {
          providerWorkoutExportId: stale.providerWorkoutExportId,
        },
      });
    }

    // A session described in text only has nothing a watch could follow
    if (
      normalized.steps.length === 0 ||
      adapter.canExport?.(normalized) === false
    ) {
      this.logger.debug(
        `Skip export (nothing to send) athlete=${athleteId} provider=${provider} workout=${workoutId} date=${date}`,
      );
      return { skipped: true };
    }

    const key = {
      athleteId_provider_workoutId_plannedDate: {
        athleteId: athleteId,
        provider: providerEnum,
        workoutId: workoutId,
        plannedDate: plannedDate,
      },
    };

    // Unchanged since its last successful export: nothing to send. Checked
    // before the record is marked pending, which would hide the success
    const existing = await this.prisma.providerWorkoutExport.findUnique({
      where: key,
    });
    if (
      existing?.status === 'success' &&
      existing.contentHash === contentHash
    ) {
      this.logger.debug(
        `Skip export (unchanged) athlete=${athleteId} provider=${provider} workout=${workoutId} date=${date}`,
      );
      return { skipped: true, externalId: existing.externalId ?? undefined };
    }

    const record = await this.prisma.providerWorkoutExport.upsert({
      where: key,
      create: {
        athleteId: athleteId,
        provider: providerEnum,
        workoutId: workoutId,
        plannedDate: plannedDate,
        status: 'pending',
        contentHash: contentHash,
        rawPayload: payload as object,
      },
      update: {
        contentHash: contentHash,
        rawPayload: payload as object,
        status: 'pending',
        errorCode: null,
        errorMessage: null,
      },
    });

    try {
      const previousScheduleId = record.scheduleId ?? undefined;

      const result = await adapter.upsertPlannedWorkout({
        athleteId,
        workoutId,
        date,
        normalized,
        previousExternalId: record.externalId ?? params.previousExternalId,
        previousScheduleId,
      });

      // updateMany: a concurrent deletion of the export is not an error
      await this.prisma.providerWorkoutExport.updateMany({
        where: {
          providerWorkoutExportId: record.providerWorkoutExportId,
        },
        data: {
          externalId: result.externalId,
          status: 'success',
          lastSyncAt: new Date(),
          attemptCount: { increment: 1 },
          scheduleId: result.scheduleId ?? null,
        },
      });
      await this.analytics?.captureForAthlete(
        athleteId,
        'workout_sent_to_device',
        { provider: providerEnum, is_update: Boolean(record.externalId) },
      );
      if (lostSteps > 0)
        await this.notifyLostTargets(athleteId, provider, date, normalized);

      return { skipped: false, externalId: result.externalId };
    } catch (err) {
      await this.prisma.providerWorkoutExport.updateMany({
        where: {
          providerWorkoutExportId: record.providerWorkoutExportId,
        },
        data: {
          status: 'failed',
          lastSyncAt: new Date(),
          attemptCount: { increment: 1 },
          errorCode: err instanceof AxiosError ? err.code : null,
          errorMessage: err instanceof Error ? err.message : 'Unknown error',
        },
      });
      throw err;
    }
  }

  /**
   * A step targeting a deleted zone would reach the watch with no target and
   * nobody would know: it takes the zone of the same name, else is counted.
   */
  private async resolveZones(athleteId: number, workout: NormalizedWorkout) {
    if (!hasZoneTargets(workout)) return { workout, lostSteps: 0 };
    const zones = await this.prisma.trainingZone.findMany({
      where: { athleteId },
      select: {
        trainingZoneId: true,
        type: true,
        index: true,
        name: true,
        values: { select: { sports: true } },
      },
    });
    return resolveExportZones(workout, zones);
  }

  // Sent only with an export that went out: an unchanged session is skipped
  // by its hash, so the athlete hears of it once per version
  private async notifyLostTargets(
    athleteId: number,
    provider: ProviderKey,
    date: string,
    workout: NormalizedWorkout,
  ) {
    if (!this.push) return;
    try {
      const athlete = await this.prisma.athlete.findUnique({
        where: { athleteId },
        select: { user: { select: { userId: true, language: true } } },
      });
      if (!athlete) return;
      const { title, body } = lostZoneTargetsNotification(
        athlete.user.language as Language,
        {
          session: workout.title?.trim() || null,
          date,
          provider: PROVIDER_NAMES[provider],
        },
      );
      await this.push.sendPushNotification({
        userId: athlete.user.userId,
        title,
        body,
        data: { type: 'workout_export_targets_lost' },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to tell athlete ${athleteId} about lost targets: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async deleteExportsForWorkout(params: { workoutId: number }): Promise<void> {
    const exports = await this.prisma.providerWorkoutExport.findMany({
      where: { workoutId: params.workoutId },
    });

    for (const exp of exports) {
      const providerKey = exp.provider.toLowerCase() as ProviderKey;
      const adapter = this.adapters[providerKey];

      if (adapter?.deletePlannedWorkout) {
        try {
          await adapter.deletePlannedWorkout({
            athleteId: exp.athleteId,
            externalId: exp.externalId,
            scheduleId: exp.scheduleId,
            date: exp.plannedDate.toISOString().split('T')[0],
          });
        } catch (err) {
          this.logger.warn(
            `Failed to delete planned workout for provider ${exp.provider} workout ${exp.workoutId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }

    await this.prisma.providerWorkoutExport.deleteMany({
      where: { workoutId: params.workoutId },
    });
  }
}
