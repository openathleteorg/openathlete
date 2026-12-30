import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';

import {
  SPORT_TYPE,
  mapPrismaWorkoutToDto,
  normalizeWorkoutForExport,
  startOfDay,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';
import { validTimeZone, zonedClock } from 'src/common/utils/time-zone';
import { WorkoutPlannedChangedEvent } from 'src/events';
import { lostZoneTargetsNotification } from 'src/modules/notification/push/workout-export';
import { PushNotificationService } from 'src/modules/notification/services/push-notification.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { ProviderExportService } from 'src/modules/providers-sync/export.service';

type ProviderKey = 'garmin' | 'suunto' | 'coros';

const PROVIDER_NAMES: Record<ProviderKey, string> = {
  garmin: 'Garmin',
  suunto: 'Suunto',
  coros: 'COROS',
};

@Injectable()
export class WorkoutSyncListener {
  private readonly logger = new Logger(WorkoutSyncListener.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly exportService: ProviderExportService,
    private readonly push: PushNotificationService,
  ) {}

  @OnEvent(WorkoutPlannedChangedEvent.SLUG, { async: true })
  async handle(event: WorkoutPlannedChangedEvent) {
    const { eventId, athleteId, workoutId, startDate, sport } = event.payload;

    // Check if date is within next 7 days (UTC)
    const now = startOfDay(new Date());
    const endDate = new Date(now);
    endDate.setUTCDate(endDate.getUTCDate() + 7);
    endDate.setUTCHours(23, 59, 59, 999);

    const eventDate = new Date(startDate);
    eventDate.setUTCHours(0, 0, 0, 0);

    if (eventDate > endDate || eventDate < now) {
      this.logger.debug(
        `Skipping workout sync: event date ${eventDate.toISOString()} is outside 7-day window`,
      );

      if (workoutId) {
        try {
          await this.exportService.deleteExportsForWorkout({ workoutId });
          this.logger.debug(
            `Deleted planned exports for workout ${workoutId} that moved outside window`,
          );
        } catch (err) {
          this.logger.warn(
            `Failed to delete planned exports for workout ${workoutId}: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }

      return;
    }

    // Get connected providers for this athlete
    const providerAccounts = await this.prisma.providerAccount.findMany({
      where: {
        athleteId: athleteId,
        provider: { in: ['GARMIN', 'SUUNTO', 'COROS'] },
        status: 'active',
        exportWorkoutsEnabled: true,
      },
    });

    if (providerAccounts.length === 0) {
      this.logger.debug(`No active providers found for athlete ${athleteId}`);
      return;
    }

    // If workout was deleted, we skip (per requirements: don't delete from provider)
    if (!workoutId) {
      this.logger.debug(
        `Workout deleted for event ${eventId}, skipping export (not deleting from providers)`,
      );
      return;
    }

    // Load workout and normalize
    const workoutRecord = await this.prisma.workout.findUnique({
      where: { workoutId: workoutId },
      include: {
        steps: {
          include: {
            targets: true,
            repeatBlock: {
              include: {
                childSteps: {
                  include: { targets: true },
                  orderBy: { orderIndex: 'asc' },
                },
              },
            },
          },
          orderBy: { orderIndex: 'asc' },
        },
      },
    });

    if (!workoutRecord) {
      this.logger.warn(`Workout ${workoutId} not found for event ${eventId}`);
      return;
    }

    // Get event to retrieve name and description
    const eventEntity = await this.prisma.event.findUnique({
      where: { eventId: eventId },
      include: {
        training: true,
        athlete: {
          select: {
            user: { select: { timeZone: true, userId: true, language: true } },
          },
        },
      },
    });

    const workoutDto = mapPrismaWorkoutToDto(workoutRecord);
    const normalized = normalizeWorkoutForExport({
      // The payload can carry the sport from before the save
      sport: (eventEntity?.training?.sport ?? sport) as SPORT_TYPE,
      title: eventEntity?.name || null,
      description: eventEntity?.training?.description || null,
      workout: workoutDto,
    });

    // The athlete's local day: a 06:00 session in Perth is the previous day in UTC
    const dateStr = zonedClock(
      new Date(startDate),
      validTimeZone(eventEntity?.athlete?.user.timeZone),
    ).date;

    // Export to all connected providers
    const exportPromises = providerAccounts.map(async (account) => {
      const providerKey = account.provider.toLowerCase() as ProviderKey;
      try {
        const result = await this.exportService.upsertPlannedExport({
          athleteId,
          provider: providerKey,
          workoutId,
          date: dateStr,
          normalized,
        });
        this.logger.debug(
          `Exported workout ${workoutId} to ${account.provider} for athlete ${athleteId}`,
        );
        return result.lostSteps ? PROVIDER_NAMES[providerKey] : null;
      } catch (err) {
        this.logger.error(
          `Failed to export workout ${workoutId} to ${account.provider} for athlete ${athleteId}: ${err instanceof Error ? err.message : String(err)}`,
          err instanceof Error ? err.stack : undefined,
        );
      }
    });

    const providers = (await Promise.all(exportPromises)).filter(Boolean);
    const user = eventEntity?.athlete?.user;
    if (!user || !providers.length) return;

    try {
      const { title, body } = lostZoneTargetsNotification(
        user.language as Language,
        {
          session: normalized.title?.trim() || null,
          date: dateStr,
          provider: providers.join(', '),
        },
      );
      await this.push.sendPushNotification({
        userId: user.userId,
        title,
        body,
        data: { type: 'workout_export_targets_lost', eventId: String(eventId) },
      });
    } catch (err) {
      this.logger.warn(
        `Failed to tell athlete ${athleteId} about lost targets: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
