import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Equipment, EquipmentType, SportType } from '@openathlete/database';
import { CreateEquipmentDto, UpdateEquipmentDto } from '@openathlete/shared';

import { AuthUser } from 'src/modules/auth/decorators/user.decorator';
import { PrismaService } from 'src/modules/prisma/services/prisma.service';

/** Distance and activity count of one piece of equipment over a period */
export type EquipmentUsage = {
  equipmentId: number;
  distance: number;
  activities: number;
};

function retiredAtAfter(
  equipment: Equipment,
  dto: UpdateEquipmentDto,
): Date | null {
  if (dto.retired) return equipment.retiredAt ?? new Date();
  // Making retired gear the default puts it back in use
  if (dto.retired === false || dto.isDefault) return null;
  return equipment.retiredAt;
}

/**
 * The athlete's equipment. Methods take an optional athleteId for callers
 * that already checked the user may work on that athlete (a coach through
 * MCP); without it they act on the user's own athlete.
 */
@Injectable()
export class EquipmentService {
  constructor(private readonly prisma: PrismaService) {}

  async createEquipment(
    user: AuthUser,
    dto: CreateEquipmentDto,
    athleteId?: number,
  ): Promise<Equipment> {
    const ownerId = await this.athleteIdOf(user, athleteId);

    if (dto.isDefault) {
      await this.prisma.equipment.updateMany({
        where: {
          athleteId: ownerId,
          sports: {
            hasSome: dto.sports,
          },
          isDefault: true,
        },
        data: {
          isDefault: false,
        },
      });
    }

    return await this.prisma.equipment.create({
      data: {
        name: dto.name,
        type: dto.type as EquipmentType,
        sports: dto.sports as SportType[],
        isDefault: dto.isDefault,
        athlete: {
          connect: {
            athleteId: ownerId,
          },
        },
      },
    });
  }

  async updateEquipment(
    user: AuthUser,
    equipmentId: number,
    dto: UpdateEquipmentDto,
    athleteId?: number,
  ): Promise<Equipment> {
    const ownerId = await this.athleteIdOf(user, athleteId);

    const equipment = await this.prisma.equipment.findFirst({
      where: {
        equipmentId: equipmentId,
        athleteId: ownerId,
      },
    });

    if (!equipment) {
      throw new NotFoundException('Equipment not found');
    }

    if (dto.retired && dto.isDefault) {
      throw new BadRequestException(
        'Retired equipment cannot be the default: retire it or make it the default, not both',
      );
    }
    const retiredAt = retiredAtAfter(equipment, dto);

    if (
      !retiredAt &&
      (dto.isDefault ?? equipment.isDefault) &&
      (dto.isDefault || dto.sports)
    ) {
      await this.prisma.equipment.updateMany({
        where: {
          athleteId: ownerId,
          equipmentId: {
            not: equipmentId,
          },
          sports: {
            hasSome: dto.sports || equipment.sports,
          },
          isDefault: true,
        },
        data: {
          isDefault: false,
        },
      });
    }

    return await this.prisma.equipment.update({
      where: {
        equipmentId: equipmentId,
      },
      data: {
        name: dto.name,
        type: dto.type as EquipmentType,
        sports: dto.sports as SportType[],
        isDefault: retiredAt ? false : dto.isDefault,
        retiredAt,
      },
    });
  }

  async deleteEquipment(user: AuthUser, equipmentId: number): Promise<void> {
    const ownerId = await this.athleteIdOf(user);

    const equipment = await this.prisma.equipment.findFirst({
      where: {
        equipmentId: equipmentId,
        athleteId: ownerId,
      },
    });

    if (!equipment) {
      throw new NotFoundException('Equipment not found');
    }

    await this.prisma.equipment.delete({
      where: {
        equipmentId: equipmentId,
      },
    });
  }

  async getMyEquipment(
    user: AuthUser,
    athleteId?: number,
  ): Promise<Equipment[]> {
    const ownerId = await this.athleteIdOf(user, athleteId);

    const equipment = await this.prisma.equipment.findMany({
      where: {
        athleteId: ownerId,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
    // The distance comes from the activities it is attached to: moving it
    // to another activity, or deleting one, keeps the total right
    const distances = await this.prisma.eventActivity.groupBy({
      by: ['equipmentId'],
      where: { equipmentId: { in: equipment.map((e) => e.equipmentId) } },
      _sum: { distance: true },
    });
    return equipment.map((item) => ({
      ...item,
      totalDistance:
        distances.find((d) => d.equipmentId === item.equipmentId)?._sum
          .distance ?? 0,
    }));
  }

  /**
   * Distance (meters) and activity count of each piece of equipment over
   * activities started between `start` and `end`, both included
   */
  async usageBetween(
    equipmentIds: number[],
    start: Date,
    end: Date,
  ): Promise<EquipmentUsage[]> {
    const usage = await this.prisma.eventActivity.groupBy({
      by: ['equipmentId'],
      where: {
        equipmentId: { in: equipmentIds },
        event: { startDate: { gte: start, lte: end } },
      },
      _sum: { distance: true },
      _count: { _all: true },
    });
    return usage.map((entry) => ({
      equipmentId: entry.equipmentId!,
      distance: entry._sum.distance ?? 0,
      activities: entry._count._all,
    }));
  }

  async getDefaultEquipmentForSport(
    user: AuthUser,
    sport: SportType,
  ): Promise<Equipment | null> {
    const ownerId = await this.athleteIdOf(user);

    return await this.prisma.equipment.findFirst({
      where: {
        athleteId: ownerId,
        sports: {
          has: sport,
        },
        isDefault: true,
        retiredAt: null,
      },
    });
  }

  private async athleteIdOf(
    user: AuthUser,
    athleteId?: number,
  ): Promise<number> {
    if (athleteId) return athleteId;
    const athlete = await this.prisma.athlete.findFirst({
      where: {
        user: {
          userId: user.userId,
        },
      },
      select: {
        athleteId: true,
      },
    });

    if (!athlete) {
      throw new NotFoundException('Athlete not found');
    }
    return athlete.athleteId;
  }
}
