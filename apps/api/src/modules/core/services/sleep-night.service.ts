import { subject } from '@casl/ability';

import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { ConnectorProvider, Prisma, SleepNight } from '@openathlete/database';
import type { SleepNightDto, SleepNightResponse } from '@openathlete/shared';

import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { type SleepNightInput, buildSleepNight } from '../helpers/sleep-night';

export interface SleepNightWrite extends SleepNightInput {
  /** Local day of waking up, YYYY-MM-DD */
  day: string;
  utcOffsetMinutes: number;
  /** What the source's daily summary knew of the night (JSON), when it has
   * no stage timeline to send — null fields stay null, never zeros */
  summary?: SleepNightDto['summary'];
}

const dayDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
const dayKey = (date: Date) => date.toISOString().slice(0, 10);
const json = (value: unknown) =>
  value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue);

/**
 * When two sources recorded the same night, the one with a heart rate
 * curve, then the one updated last, as the daily sleep metrics keep the
 * latest source
 */
export function preferredNight(nights: SleepNight[]): SleepNight | null {
  return (
    [...nights].sort(
      (a, b) =>
        Number(b.heartRate !== null) - Number(a.heartRate !== null) ||
        b.updatedAt.getTime() - a.updatedAt.getTime(),
    )[0] ?? null
  );
}

export function toSleepNightDto(night: SleepNight): SleepNightDto {
  return {
    date: dayKey(night.date),
    source: night.source,
    startAt: night.startAt.toISOString(),
    endAt: night.endAt.toISOString(),
    utcOffsetMinutes: night.utcOffsetMinutes,
    heartRate: night.heartRate as SleepNightDto['heartRate'],
    stages: night.stages as SleepNightDto['stages'],
    hrv: night.hrv as SleepNightDto['hrv'],
    summary: (night.summary as SleepNightDto['summary']) ?? null,
    hrMin: night.hrMin,
    hrMinAt: night.hrMinAt?.toISOString() ?? null,
    hrAvg: night.hrAvg,
    hrFirstHourAvg: night.hrFirstHourAvg,
    hrCoverage: night.hrCoverage,
  };
}

@Injectable()
export class SleepNightService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
  ) {}

  find(athleteId: number, day: string, source: ConnectorProvider) {
    return this.prisma.sleepNight.findUnique({
      where: {
        athleteId_date_source: { athleteId, date: dayDate(day), source },
      },
    });
  }

  /** A source's night, replacing what it sent before for that night */
  async save(
    athleteId: number,
    source: ConnectorProvider,
    night: SleepNightWrite,
  ): Promise<SleepNight> {
    const series = buildSleepNight(night);
    const data = {
      startAt: night.startAt,
      endAt: night.endAt,
      utcOffsetMinutes: night.utcOffsetMinutes,
      ...series,
      heartRate: json(series.heartRate),
      stages: json(series.stages),
      hrv: json(series.hrv),
      summary: json(night.summary ?? null),
    };
    const date = dayDate(night.day);
    return this.prisma.sleepNight.upsert({
      where: { athleteId_date_source: { athleteId, date, source } },
      create: { athleteId, date, source, ...data },
      update: data,
    });
  }

  /** A source's nights that overlap [from, to) */
  overlapping(
    athleteId: number,
    source: ConnectorProvider,
    from: Date,
    to: Date,
  ) {
    return this.prisma.sleepNight.findMany({
      where: { athleteId, source, startAt: { lt: to }, endAt: { gt: from } },
    });
  }

  private async readableAthleteId(user: AuthUser, athleteId?: number) {
    if (!athleteId) {
      const own = await this.prisma.athlete.findUnique({
        where: { userId: user.userId },
        select: { athleteId: true },
      });
      if (!own) throw new NotFoundException('Athlete not found');
      return own.athleteId;
    }
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    const ability = await this.abilities.getFor({ user });
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }
    return athleteId;
  }

  /**
   * The night of `date` (the latest night without one), and the dates of
   * the nights around it, to step from one to the next.
   */
  async getNight(
    user: AuthUser,
    athleteId?: number,
    date?: string,
  ): Promise<SleepNightResponse> {
    const id = await this.readableAthleteId(user, athleteId);
    const target = date
      ? dayDate(date)
      : (
          await this.prisma.sleepNight.findFirst({
            where: { athleteId: id },
            orderBy: { date: 'desc' },
            select: { date: true },
          })
        )?.date;
    if (!target) return { night: null, previousDate: null, nextDate: null };

    const [nights, previous, next] = await Promise.all([
      this.prisma.sleepNight.findMany({
        where: { athleteId: id, date: target },
      }),
      this.prisma.sleepNight.findFirst({
        where: { athleteId: id, date: { lt: target } },
        orderBy: { date: 'desc' },
        select: { date: true },
      }),
      this.prisma.sleepNight.findFirst({
        where: { athleteId: id, date: { gt: target } },
        orderBy: { date: 'asc' },
        select: { date: true },
      }),
    ]);
    const night = preferredNight(nights);
    return {
      night: night ? toSleepNightDto(night) : null,
      previousDate: previous ? dayKey(previous.date) : null,
      nextDate: next ? dayKey(next.date) : null,
    };
  }

  /** The preferred night of each day from `from`, for summaries and the AI */
  async nightsFrom(athleteId: number, from: Date): Promise<SleepNight[]> {
    const nights = await this.prisma.sleepNight.findMany({
      where: { athleteId, date: { gte: from } },
      orderBy: { date: 'asc' },
    });
    const byDay = new Map<string, SleepNight[]>();
    for (const night of nights) {
      const key = dayKey(night.date);
      byDay.set(key, [...(byDay.get(key) ?? []), night]);
    }
    return [...byDay.values()]
      .map(preferredNight)
      .filter((night): night is SleepNight => night !== null);
  }
}
