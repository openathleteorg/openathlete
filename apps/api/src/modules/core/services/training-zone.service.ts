import { subject } from '@casl/ability';

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { SportType, TrainingZoneType } from '@openathlete/database';
import {
  CreateTrainingZoneDto,
  UpdateTrainingZoneDto,
  zonePaletteColor,
} from '@openathlete/shared';

import { PlannedLoadInputsChangedEvent } from 'src/events';
import { CaslAbilityFactory } from 'src/modules/auth';
import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

import { planZoneSet, zoneSetError } from '../helpers/zone-sets';

export type ZoneSetInput = {
  name?: string;
  description?: string;
  min: number;
  max: number;
  color?: string;
};

@Injectable()
export class TrainingZoneService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly abilities: CaslAbilityFactory,
    @Optional() private readonly eventEmitter?: EventEmitter2,
  ) {}

  async getAllForAthlete(user: AuthUser, athleteId: number) {
    const ability = await this.abilities.getFor({ user });
    // Check access to athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('read', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to access this athlete');
    }
    const zones = await this.prisma.trainingZone.findMany({
      where: { athleteId: athleteId },
      include: { values: true },
      orderBy: { index: 'asc' },
    });
    return zones;
  }

  /**
   * Time in zones depends on the zones: the background job reads it again.
   * So does the load of planned sessions set in zones: the recalculation job
   * estimates it again.
   */
  private async afterZonesChange(athleteId: number) {
    await this.prisma.eventActivity.updateMany({
      where: { event: { athleteId } },
      data: { intensityVersion: 0 },
    });
    this.eventEmitter?.emit(
      PlannedLoadInputsChangedEvent.SLUG,
      new PlannedLoadInputsChangedEvent({ athleteId }),
    );
  }

  async create(user: AuthUser, dto: CreateTrainingZoneDto) {
    const ability = await this.abilities.getFor({ user });
    // Check access to athlete
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: dto.athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to update this athlete');
    }
    const existingCount = await this.prisma.trainingZone.count({
      where: { athleteId: dto.athleteId, type: dto.type },
    });
    const zone = await this.prisma.trainingZone.create({
      data: {
        name: dto.name,
        description: dto.description ?? '',
        index: existingCount,
        type: dto.type,
        color: dto.color,
        athleteId: dto.athleteId,
        values: {
          create: [{ min: dto.min, max: dto.max, sports: dto.sports }],
        },
      },
      include: { values: true },
    });
    await this.afterZonesChange(dto.athleteId);
    return zone;
  }

  async update(
    user: AuthUser,
    trainingZoneId: number,
    dto: UpdateTrainingZoneDto,
  ) {
    const ability = await this.abilities.getFor({ user });
    const zone = await this.prisma.trainingZone.findUnique({
      where: { trainingZoneId: trainingZoneId },
      include: { values: true },
    });
    if (!zone) throw new NotFoundException('Training zone not found');
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: zone.athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to update this athlete');
    }
    const sameSports = (sports: string[]) =>
      [...sports].sort().join() === [...dto.sports].sort().join();
    // Several ranges are one per set of sports: only that one changes
    const value =
      zone.values.length > 1
        ? zone.values.find((candidate) => sameSports(candidate.sports))
        : zone.values[0];
    if (zone.values.length > 1 && !value) {
      throw new BadRequestException(
        'This zone has a range per set of sports: give the sports of the range to change.',
      );
    }
    const range = { min: dto.min, max: dto.max, sports: dto.sports };
    const updatedZone = await this.prisma.trainingZone.update({
      where: { trainingZoneId: trainingZoneId },
      data: {
        name: dto.name,
        description: dto.description ?? '',
        color: dto.color,
        ...(dto.type && { type: dto.type }),
        values: value
          ? {
              update: [
                {
                  where: { trainingZoneValueId: value.trainingZoneValueId },
                  data: range,
                },
              ],
            }
          : { create: [range] },
      },
      include: { values: true },
    });
    await this.afterZonesChange(zone.athleteId);
    return updatedZone;
  }

  /**
   * Makes `zones` the athlete's set of zones of a type for these sports, in
   * one go: the set's rows are reused in order, extra zones created, surplus
   * ones deleted. Other sets give up these sports, and one left without any
   * is deleted. Returns the set and the sets that gave up sports.
   */
  async replaceSet(
    user: AuthUser,
    athleteId: number,
    type: TrainingZoneType,
    sports: SportType[],
    zones: ZoneSetInput[],
  ) {
    const ability = await this.abilities.getFor({ user });
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to update this athlete');
    }
    const targetSports = [...new Set(sports)];
    if (!targetSports.length) {
      throw new BadRequestException('A set of zones needs at least one sport.');
    }
    const invalid = zoneSetError(type, zones);
    if (invalid) throw new BadRequestException(invalid);

    const result = await this.prisma.$transaction(async (tx) => {
      // Parallel sport edits can both trim the same all-sports range.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7140, ${athleteId}::int)`;
      const existing = await tx.trainingZone.findMany({
        where: { athleteId, type },
        include: { values: true },
      });
      const plan = planZoneSet(existing, targetSports, zones.length);
      const byId = new Map(existing.map((zone) => [zone.trainingZoneId, zone]));
      const fields = (position: number) => {
        const zone = zones[position];
        return {
          name: zone.name || `Zone ${position + 1}`,
          description: zone.description ?? '',
          color: zone.color ?? zonePaletteColor(position, zones.length),
        };
      };

      const deleted = [
        ...plan.surplus,
        ...plan.removed.flatMap((set) => set.zoneIds),
      ];
      if (deleted.length) {
        await tx.trainingZoneValue.deleteMany({
          where: { trainingZoneId: { in: deleted } },
        });
        await tx.trainingZone.deleteMany({
          where: { trainingZoneId: { in: deleted } },
        });
      }
      for (const trimmed of plan.trimmed) {
        for (const id of trimmed.zoneIds) {
          for (const value of byId.get(id)!.values) {
            const sports = value.sports.length
              ? value.sports.filter((sport) => trimmed.sports.includes(sport))
              : trimmed.sports;
            const where = { trainingZoneValueId: value.trainingZoneValueId };
            if (!sports.length) {
              await tx.trainingZoneValue.delete({ where });
            } else if (sports.length !== value.sports.length) {
              await tx.trainingZoneValue.update({ where, data: { sports } });
            }
          }
        }
      }

      const setIds: number[] = [...plan.reused];
      for (const [position, zoneId] of plan.reused.entries()) {
        const [first, ...others] = byId.get(zoneId)!.values;
        if (others.length) {
          await tx.trainingZoneValue.deleteMany({
            where: {
              trainingZoneValueId: {
                in: others.map((value) => value.trainingZoneValueId),
              },
            },
          });
        }
        const range = {
          min: zones[position].min,
          max: zones[position].max,
          sports: targetSports,
        };
        await tx.trainingZone.update({
          where: { trainingZoneId: zoneId },
          data: {
            ...fields(position),
            values: first
              ? {
                  update: [
                    {
                      where: { trainingZoneValueId: first.trainingZoneValueId },
                      data: range,
                    },
                  ],
                }
              : { create: [range] },
          },
        });
      }
      for (let created = 0; created < plan.created; created++) {
        const position = plan.reused.length + created;
        const zone = await tx.trainingZone.create({
          data: {
            ...fields(position),
            index: plan.order.findIndex(
              (slot) => 'created' in slot && slot.created === created,
            ),
            type,
            athleteId,
            values: {
              create: [
                {
                  min: zones[position].min,
                  max: zones[position].max,
                  sports: targetSports,
                },
              ],
            },
          },
        });
        setIds.push(zone.trainingZoneId);
      }

      // Indexes order the zones of a type, and a set's zones by their rank
      for (const [index, slot] of plan.order.entries()) {
        if (!('zoneId' in slot) || byId.get(slot.zoneId)?.index === index) {
          continue;
        }
        await tx.trainingZone.update({
          where: { trainingZoneId: slot.zoneId },
          data: { index },
        });
      }

      const set = await tx.trainingZone.findMany({
        where: { trainingZoneId: { in: setIds } },
        include: { values: true },
        orderBy: { index: 'asc' },
      });
      return {
        set,
        trimmed: plan.trimmed,
        removed: plan.removed,
        surplus: plan.surplus,
      };
    });
    await this.afterZonesChange(athleteId);
    return result;
  }

  async delete(user: AuthUser, trainingZoneId: number) {
    const ability = await this.abilities.getFor({ user });
    const zone = await this.prisma.trainingZone.findUnique({
      where: { trainingZoneId: trainingZoneId },
    });
    if (!zone) throw new NotFoundException('Training zone not found');
    const athlete = await this.prisma.athlete.findUnique({
      where: { athleteId: zone.athleteId },
    });
    if (!athlete) throw new NotFoundException('Athlete not found');
    if (!ability.can('update', subject('Athlete', athlete))) {
      throw new ForbiddenException('Not allowed to update this athlete');
    }
    await this.prisma.trainingZoneValue.deleteMany({
      where: { trainingZoneId: trainingZoneId },
    });
    await this.prisma.trainingZone.delete({
      where: { trainingZoneId: trainingZoneId },
    });
    await this.afterZonesChange(zone.athleteId);
    return { success: true };
  }
}
