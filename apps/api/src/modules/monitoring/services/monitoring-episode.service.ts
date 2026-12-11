import { Injectable, NotFoundException } from '@nestjs/common';

import { MonitoringLevel, Prisma } from '@openathlete/database';
import {
  CoachAlertDto,
  ReadinessDto,
  autoAlertEnabled,
  metricProfile,
  readCoachDashboardSettings,
} from '@openathlete/shared';

import { Language } from 'src/common/constants/languages.constant';
import { addDaysToDateKey } from 'src/common/utils/time-zone';
import { monitoringAlertNotification } from 'src/modules/notification/push/monitoring-alert';
import { PushNotificationService } from 'src/modules/notification/services/push-notification.service';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/** A value about an older day is no news: no push */
const RECENT_DAYS = 2;
/** Days back in the norm that close an episode */
const DAYS_TO_CLOSE = 2;

const keyOf = (signal: ReadinessDto['signals'][number]) =>
  signal.customMetricId !== undefined
    ? `custom:${signal.customMetricId}`
    : (signal.metricType ?? null);

const dateOf = (day: string) => new Date(`${day}T00:00:00Z`);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

export interface EpisodeCoach {
  userId: number;
  language: string;
  coachDashboard: unknown;
}

/**
 * Episodes of the automatic alerts: an athlete's metric away from their
 * norm, as one coach follows it. Opened when a signal reaches `alert`,
 * notified once, closed after two days back in the norm.
 */
@Injectable()
export class MonitoringEpisodeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushNotificationService,
  ) {}

  /**
   * Brings a coach's episodes for one athlete up to date with today's
   * readiness, and notifies the new ones. Returns the pushes delivered.
   */
  async evaluate(
    coach: EpisodeCoach,
    athlete: { athleteId: number; name: string },
    readiness: ReadinessDto,
    today: string,
    now = new Date(),
  ): Promise<number> {
    const settings = readCoachDashboardSettings(
      coach.coachDashboard,
    ).autoAlerts;
    const open = await this.prisma.coachMonitoringEpisode.findMany({
      where: {
        coachUserId: coach.userId,
        athleteId: athlete.athleteId,
        resolvedAt: null,
      },
    });
    const signals = new Map(
      readiness.signals
        .map((signal) => [keyOf(signal), signal] as const)
        .filter(
          (entry): entry is [string, (typeof readiness.signals)[number]] =>
            entry[0] !== null && autoAlertEnabled(settings, entry[0]),
        ),
    );

    // Episodes going on: back in the norm two days in a row closes them
    for (const episode of open) {
      const signal = signals.get(episode.metricKey);
      if (signal && signal.level !== 'usual') {
        await this.prisma.coachMonitoringEpisode.update({
          where: { episodeId: episode.episodeId },
          data: {
            normalSince: null,
            current: signal.current,
            low: signal.low,
            high: signal.high,
          },
        });
        continue;
      }
      const normalSince = episode.normalSince
        ? dayOf(episode.normalSince)
        : today;
      const closes = addDaysToDateKey(normalSince, DAYS_TO_CLOSE - 1) <= today;
      await this.prisma.coachMonitoringEpisode.update({
        where: { episodeId: episode.episodeId },
        data: closes
          ? { resolvedAt: now }
          : { normalSince: dateOf(normalSince) },
      });
    }

    let delivered = 0;
    const known = new Set(open.map((episode) => episode.metricKey));
    for (const [metricKey, signal] of signals) {
      if (signal.level !== 'alert' || known.has(metricKey)) continue;
      if (signal.current === null) continue;
      let episodeId: number;
      try {
        const created = await this.prisma.coachMonitoringEpisode.create({
          data: {
            coachUserId: coach.userId,
            athleteId: athlete.athleteId,
            metricKey,
            level: MonitoringLevel.ALERT,
            startedOn: dateOf(signal.since ?? today),
            current: signal.current,
            low: signal.low,
            high: signal.high,
          },
        });
        episodeId = created.episodeId;
      } catch (error) {
        // The API or the worker opened it a moment ago: theirs to notify
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        )
          continue;
        throw error;
      }

      const latest = signal.recent.at(-1)?.day ?? null;
      const fresh =
        latest !== null && addDaysToDateKey(latest, RECENT_DAYS) >= today;
      if (!settings.push || !fresh) continue;
      // Claimed before sending: one push per episode, whoever runs first
      const claimed = await this.prisma.coachMonitoringEpisode.updateMany({
        where: { episodeId, notifiedAt: null },
        data: { notifiedAt: now },
      });
      if (claimed.count === 0) continue;
      const profile = signal.metricType
        ? metricProfile(signal.metricType)
        : null;
      const { title, body } = monitoringAlertNotification(
        coach.language as Language,
        athlete.name,
        {
          metricKey,
          label: signal.label,
          current: signal.current,
          low: signal.low,
          high: signal.high,
          unit: signal.unit,
          decimals: profile?.decimals ?? 1,
          since: signal.since ?? today,
          today,
        },
      );
      const sent = await this.push.sendPushNotification({
        userId: coach.userId,
        title,
        body,
        data: {
          type: 'monitoring_alert',
          athleteId: String(athlete.athleteId),
          metricKey,
        },
      });
      if (sent) delivered++;
    }
    return delivered;
  }

  /** Open episodes of a coach, by athlete then metric key */
  async openEpisodes(coachUserId: number, athleteIds: number[]) {
    const episodes = await this.prisma.coachMonitoringEpisode.findMany({
      where: { coachUserId, athleteId: { in: athleteIds }, resolvedAt: null },
      select: {
        athleteId: true,
        metricKey: true,
        acknowledgedAt: true,
        createdAt: true,
      },
    });
    const byAthlete = new Map<number, Map<string, (typeof episodes)[number]>>();
    for (const episode of episodes) {
      const entry = byAthlete.get(episode.athleteId) ?? new Map();
      entry.set(episode.metricKey, episode);
      byAthlete.set(episode.athleteId, entry);
    }
    return byAthlete;
  }

  /**
   * "Seen": the coach's open episodes of an athlete stay shown, faded, and
   * leave the counts until a new one opens.
   */
  async acknowledge(coachUserId: number, athleteId: number, now = new Date()) {
    const link = await this.prisma.coachAthlete.findFirst({
      where: { userId: coachUserId, athleteId },
      select: { coachAthleteId: true },
    });
    if (!link) throw new NotFoundException();
    const { count } = await this.prisma.coachMonitoringEpisode.updateMany({
      where: { coachUserId, athleteId, resolvedAt: null, acknowledgedAt: null },
      data: { acknowledgedAt: now },
    });
    return { acknowledged: count };
  }

  /**
   * The readiness a coach sees: signals of open episodes marked seen are
   * faded and left out of the level, alerts of the metrics they follow
   * listed for the watchlist.
   */
  applyToReadiness(
    readiness: ReadinessDto,
    episodes: Map<string, { acknowledgedAt: Date | null }> | undefined,
    coachDashboard: unknown,
  ): { readiness: ReadinessDto; alerts: CoachAlertDto[] } {
    const settings = readCoachDashboardSettings(coachDashboard).autoAlerts;
    const signals = readiness.signals.map((signal) => {
      const key = keyOf(signal);
      const episode = key ? episodes?.get(key) : undefined;
      return { ...signal, acknowledged: Boolean(episode?.acknowledgedAt) };
    });
    const counted = signals.filter((signal) => !signal.acknowledged);
    const worst = counted.find((signal) => signal.level !== 'usual')?.level;
    const level =
      readiness.level === 'unknown'
        ? 'unknown'
        : worst === 'alert'
          ? 'alert'
          : worst === 'watch'
            ? 'watch'
            : 'ok';
    const alerts: CoachAlertDto[] = counted
      .filter((signal) => {
        const key = keyOf(signal);
        return (
          key !== null &&
          signal.level !== 'usual' &&
          autoAlertEnabled(settings, key)
        );
      })
      .map((signal) => ({
        type: 'baseline' as const,
        metricKey: keyOf(signal) as string,
        kind: signal.kind,
        level: signal.level as 'watch' | 'alert',
        current: signal.current,
        low: signal.low,
        high: signal.high,
        unit: signal.unit,
        since: signal.since,
        ...(signal.label ? { label: signal.label } : {}),
      }));
    return { readiness: { ...readiness, level, signals }, alerts };
  }
}
