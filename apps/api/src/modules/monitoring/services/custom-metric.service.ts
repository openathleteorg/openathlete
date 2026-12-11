import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  AthleteCustomMetricDto,
  CreateCustomMetricDto,
  CustomMetricDto,
  Feature,
  MAX_CUSTOM_METRICS,
  SaveCustomMetricValueDto,
  UpdateCustomMetricDto,
  customMetricProfile,
} from '@openathlete/shared';

import { PrismaService } from 'src/modules/prisma/services/prisma.service';
import { FeatureAccessService } from 'src/modules/subscription/services/feature-access.service';

import type { CustomSeries } from './monitoring.service';

const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
const dayKey = (date: Date) => date.toISOString().slice(0, 10);

/**
 * A coach's own measurements: defining them is a coach tool, entering and
 * reading values is not (a lock never stops what already runs). Values
 * belong to the athlete: only their linked coaches and themselves see them.
 */
@Injectable()
export class CustomMetricService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly features: FeatureAccessService,
  ) {}

  async list(coachUserId: number): Promise<CustomMetricDto[]> {
    const metrics = await this.prisma.customMetric.findMany({
      where: { coachUserId },
      orderBy: [{ archivedAt: 'asc' }, { createdAt: 'asc' }],
      include: { _count: { select: { values: true } } },
    });
    return metrics.map((metric) => ({
      customMetricId: metric.customMetricId,
      name: metric.name,
      unit: metric.unit,
      direction: metric.direction,
      decimals: metric.decimals,
      athleteCanLog: metric.athleteCanLog,
      template: metric.template,
      archived: metric.archivedAt !== null,
      valueCount: metric._count.values,
    }));
  }

  async create(
    coachUserId: number,
    body: CreateCustomMetricDto,
  ): Promise<CustomMetricDto> {
    await this.features.assertAsCoach(coachUserId, Feature.CUSTOM_METRICS);
    const count = await this.prisma.customMetric.count({
      where: { coachUserId },
    });
    if (count >= MAX_CUSTOM_METRICS) {
      throw new BadRequestException('CUSTOM_METRIC_LIMIT');
    }
    const metric = await this.prisma.customMetric.create({
      data: { ...body, template: body.template ?? null, coachUserId },
    });
    return {
      customMetricId: metric.customMetricId,
      name: metric.name,
      unit: metric.unit,
      direction: metric.direction,
      decimals: metric.decimals,
      athleteCanLog: metric.athleteCanLog,
      template: metric.template,
      archived: false,
      valueCount: 0,
    };
  }

  /** Archiving stays free; changing the definition is the coach tool */
  async update(
    coachUserId: number,
    customMetricId: number,
    { archived, ...changes }: UpdateCustomMetricDto,
    now = new Date(),
  ): Promise<void> {
    await this.owned(coachUserId, customMetricId);
    if (Object.keys(changes).length) {
      await this.features.assertAsCoach(coachUserId, Feature.CUSTOM_METRICS);
    }
    await this.prisma.customMetric.update({
      where: { customMetricId },
      data: {
        ...changes,
        ...(archived !== undefined && { archivedAt: archived ? now : null }),
      },
    });
  }

  /** Erases the measure and every value of it */
  async remove(coachUserId: number, customMetricId: number): Promise<void> {
    await this.owned(coachUserId, customMetricId);
    await this.prisma.customMetric.delete({ where: { customMetricId } });
  }

  async saveValue(
    coachUserId: number,
    customMetricId: number,
    athleteId: number,
    body: SaveCustomMetricValueDto,
  ): Promise<void> {
    await this.owned(coachUserId, customMetricId);
    await this.assertCoaches(coachUserId, athleteId);
    await this.upsert(customMetricId, athleteId, body, coachUserId);
  }

  async deleteValue(
    coachUserId: number,
    customMetricId: number,
    athleteId: number,
    date: string,
  ): Promise<void> {
    await this.owned(coachUserId, customMetricId);
    await this.assertCoaches(coachUserId, athleteId);
    await this.prisma.customMetricValue.deleteMany({
      where: { customMetricId, athleteId, date: day(date) },
    });
  }

  /** The measures of the athlete's coaches they have values of or can log */
  async forAthlete(athleteId: number): Promise<AthleteCustomMetricDto[]> {
    const coaches = await this.prisma.coachAthlete.findMany({
      where: { athleteId },
      select: { userId: true },
    });
    const metrics = await this.prisma.customMetric.findMany({
      where: {
        coachUserId: { in: coaches.map((coach) => coach.userId) },
        archivedAt: null,
        OR: [{ athleteCanLog: true }, { values: { some: { athleteId } } }],
      },
      include: {
        coach: { select: { firstName: true, lastName: true } },
        values: {
          where: { athleteId },
          orderBy: { date: 'asc' },
          select: { date: true, value: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    return metrics.map((metric) => ({
      customMetricId: metric.customMetricId,
      name: metric.name,
      unit: metric.unit,
      direction: metric.direction,
      decimals: metric.decimals,
      athleteCanLog: metric.athleteCanLog,
      coachName: [metric.coach.firstName, metric.coach.lastName]
        .filter(Boolean)
        .join(' '),
      values: metric.values.map((value) => ({
        date: dayKey(value.date),
        value: value.value,
      })),
    }));
  }

  /** The athlete logs a measure their coach opened to them */
  async saveOwnValue(
    userId: number,
    athleteId: number,
    customMetricId: number,
    body: SaveCustomMetricValueDto,
  ): Promise<void> {
    await this.assertAthleteMayLog(athleteId, customMetricId);
    await this.upsert(customMetricId, athleteId, body, userId);
  }

  async deleteOwnValue(
    athleteId: number,
    customMetricId: number,
    date: string,
  ): Promise<void> {
    await this.assertAthleteMayLog(athleteId, customMetricId);
    await this.prisma.customMetricValue.deleteMany({
      where: { customMetricId, athleteId, date: day(date) },
    });
  }

  /**
   * The coach's measures for the monitoring: one query for every athlete
   * of the dashboard.
   */
  async seriesFor(
    coachUserId: number,
    athleteIds: number[],
    from: Date,
  ): Promise<Map<number, CustomSeries[]>> {
    const metrics = await this.prisma.customMetric.findMany({
      where: { coachUserId, archivedAt: null },
      select: {
        customMetricId: true,
        name: true,
        unit: true,
        direction: true,
        decimals: true,
        template: true,
        values: {
          where: { athleteId: { in: athleteIds }, date: { gte: from } },
          orderBy: { date: 'asc' },
          select: { athleteId: true, date: true, value: true },
        },
      },
    });
    const byAthlete = new Map<number, CustomSeries[]>();
    for (const metric of metrics) {
      const profile = customMetricProfile(metric);
      for (const athleteId of athleteIds) {
        const series = metric.values
          .filter((value) => value.athleteId === athleteId)
          .map((value) => ({ day: dayKey(value.date), value: value.value }));
        if (!series.length) continue;
        const list = byAthlete.get(athleteId) ?? [];
        list.push({
          customMetricId: metric.customMetricId,
          name: metric.name,
          unit: metric.unit,
          decimals: metric.decimals,
          profile,
          series,
        });
        byAthlete.set(athleteId, list);
      }
    }
    return byAthlete;
  }

  /** The latest value of each measure, for the dashboard columns */
  async latestFor(
    coachUserId: number,
    athleteIds: number[],
  ): Promise<Map<number, Record<string, { value: number; date: string }>>> {
    const values = await this.prisma.customMetricValue.findMany({
      where: {
        athleteId: { in: athleteIds },
        customMetric: { coachUserId, archivedAt: null },
      },
      distinct: ['customMetricId', 'athleteId'],
      orderBy: [
        { customMetricId: 'asc' },
        { athleteId: 'asc' },
        { date: 'desc' },
      ],
      select: {
        customMetricId: true,
        athleteId: true,
        date: true,
        value: true,
      },
    });
    const latest = new Map<
      number,
      Record<string, { value: number; date: string }>
    >();
    for (const value of values) {
      const record = latest.get(value.athleteId) ?? {};
      record[`custom:${value.customMetricId}`] = {
        value: value.value,
        date: dayKey(value.date),
      };
      latest.set(value.athleteId, record);
    }
    return latest;
  }

  private upsert(
    customMetricId: number,
    athleteId: number,
    { date, value }: SaveCustomMetricValueDto,
    enteredByUserId: number,
  ) {
    return this.prisma.customMetricValue.upsert({
      where: {
        customMetricId_athleteId_date: {
          customMetricId,
          athleteId,
          date: day(date),
        },
      },
      create: {
        customMetricId,
        athleteId,
        date: day(date),
        value,
        enteredByUserId,
      },
      update: { value, enteredByUserId },
    });
  }

  private async owned(coachUserId: number, customMetricId: number) {
    const metric = await this.prisma.customMetric.findFirst({
      where: { customMetricId, coachUserId },
      select: { customMetricId: true },
    });
    if (!metric) throw new NotFoundException();
  }

  private async assertCoaches(coachUserId: number, athleteId: number) {
    const link = await this.prisma.coachAthlete.findFirst({
      where: { userId: coachUserId, athleteId },
      select: { coachAthleteId: true },
    });
    if (!link) throw new NotFoundException();
  }

  private async assertAthleteMayLog(athleteId: number, customMetricId: number) {
    const metric = await this.prisma.customMetric.findFirst({
      where: {
        customMetricId,
        athleteCanLog: true,
        archivedAt: null,
        coach: { coachAthletes: { some: { athleteId } } },
      },
      select: { customMetricId: true },
    });
    if (!metric) throw new NotFoundException();
  }
}
